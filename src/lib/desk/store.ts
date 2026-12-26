// Runs calls against the database: loads the clinic's calendar and pages,
// passes each thing the caller says to the conversation engine, and saves the
// turns, bookings, call-backs and confirmation texts that come out of it.
import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { applyEvents, greetingFor, initialState, step, toSpeech } from "./engine";
import { answerFromChunks, rephrase } from "./knowledge";
import { formatPhone } from "./parse";
import { confirmationText, sendConfirmation } from "./confirm";
import { outcomeOf, summarize } from "./summary";
import { appTimeZone, parseHhmm, shortDay, spokenTime, toLocal, weekdayOf } from "./time";
import type { DeskContext, DeskEvent, DeskState, ExistingBooking } from "./types";

type Db = Prisma.TransactionClient | typeof prisma;

export async function loadContext(opts: { now?: Date; callerPhone?: string | null; db?: Db } = {}): Promise<DeskContext> {
  const db = opts.db ?? prisma;
  const now = opts.now ?? new Date();
  const [business, services, hours, bookings, chunks] = await Promise.all([
    db.business.findFirst(),
    db.service.findMany({ where: { active: true }, orderBy: [{ sort: "asc" }, { id: "asc" }] }),
    db.openingHours.findMany(),
    db.booking.findMany({ where: { end: { gte: new Date(now.getTime() - 86_400_000) } } }),
    db.chunk.findMany({ include: { source: { select: { title: true } } } }),
  ]);
  const name = business?.spokenName ?? "the clinic";
  const knowledge = chunks.map((c) => ({ heading: c.heading, text: c.text, sourceTitle: c.source.title }));
  return {
    now,
    tz: appTimeZone(),
    businessName: name,
    services: services.map((s) => ({ id: s.id, name: s.name, minutes: s.minutes, price: s.price, keywords: s.keywords.split(",").map((k) => k.trim()).filter(Boolean) })),
    hours: [0, 1, 2, 3, 4, 5, 6].map((d) => {
      const h = hours.find((x) => x.weekday === d);
      return h && !h.closed ? { open: parseHhmm(h.open), close: parseHhmm(h.close) } : null;
    }),
    bookings: bookings.map(toExisting),
    answer: async (q, prev) => {
      const a = answerFromChunks(q, prev, knowledge);
      return a ? { ...a, text: await rephrase(name, q, a.text) } : null;
    },
    callerPhone: opts.callerPhone ?? null,
    minNoticeMinutes: business?.minNotice ?? 60,
    refPrefix: business?.refPrefix ?? "LK",
  };
}

function toExisting(b: { id: number; ref: string; serviceName: string; start: Date; end: Date; name: string; phone: string; status: string }): ExistingBooking {
  return { id: b.id, ref: b.ref, serviceName: b.serviceName, start: b.start, end: b.end, name: b.name, phone: b.phone, status: b.status === "Cancelled" ? "Cancelled" : "Confirmed" };
}

export function isAfterHours(at: Date, ctx: Pick<DeskContext, "tz" | "hours">) {
  const l = toLocal(at, ctx.tz);
  const h = ctx.hours[weekdayOf(l.day)];
  return !h || l.minutes < h.open || l.minutes >= h.close;
}

// ---------------------------------------------------------------- the booking card on the call screen

export type Card = {
  status: "empty" | "collecting" | "confirmed" | "rescheduled" | "cancelled";
  service?: string;
  minutes?: number;
  price?: number;
  day?: string;
  time?: string;
  name?: string;
  phone?: string;
  ref?: string;
};

export function cardFor(state: DeskState, events: DeskEvent[], ctx: DeskContext): Card {
  const done = [...events].reverse().find((e) => e.type === "booking.created" || e.type === "booking.rescheduled" || e.type === "booking.cancelled");
  if (done && done.type !== "booking.cancelled") {
    const svc = ctx.services.find((s) => s.name === done.serviceName);
    const l = toLocal(done.start, ctx.tz);
    return {
      status: done.type === "booking.created" ? "confirmed" : "rescheduled",
      service: done.serviceName,
      minutes: svc?.minutes,
      price: svc?.price,
      day: shortDay(l.day),
      time: spokenTime(l.minutes),
      name: done.name,
      phone: formatPhone(done.phone),
      ref: done.ref,
    };
  }
  if (done && done.type === "booking.cancelled") {
    const l = toLocal(done.start, ctx.tz);
    return { status: "cancelled", service: done.serviceName, day: shortDay(l.day), time: spokenTime(l.minutes), name: done.name, phone: formatPhone(done.phone), ref: done.ref };
  }
  if (state.mode !== "booking" && !(state.mode === "reschedule" && state.target?.verified)) return { status: "empty" };
  const d = state.draft;
  const svc = ctx.services.find((s) => s.id === d.serviceId);
  return {
    status: "collecting",
    service: svc?.name,
    minutes: svc?.minutes,
    price: svc?.price,
    day: d.day ? shortDay(d.day) : undefined,
    time: d.time !== undefined ? spokenTime(d.time) : undefined,
    name: d.name,
    phone: d.phone ? formatPhone(d.phone) : undefined,
    ref: state.mode === "reschedule" ? state.target?.ref : undefined,
  };
}

// ---------------------------------------------------------------- calls

export type TurnResult = {
  callId: number;
  reply: string;
  speech: string;
  ended: boolean;
  card: Card;
  messages: { to: string; body: string }[];
  events: string[];
};

export async function startCall(opts: { channel: "web" | "phone"; externalId?: string; callerPhone?: string | null; now?: Date }) {
  const now = opts.now ?? new Date();
  await closeStaleCalls(now);
  const [ctx, business] = await Promise.all([loadContext({ now, callerPhone: opts.callerPhone }), prisma.business.findFirst()]);
  const reply = greetingFor(ctx, business?.greeting);
  const call = await prisma.call.create({
    data: {
      channel: opts.channel,
      externalId: opts.externalId,
      startedAt: now,
      callerPhone: opts.callerPhone ? formatPhone(opts.callerPhone) : null,
      afterHours: isAfterHours(now, ctx),
      state: JSON.stringify(initialState()),
      turns: { create: { role: "desk", text: reply, at: now } },
    },
  });
  return { callId: call.id, reply, speech: toSpeech(reply) };
}

export class CallError extends Error {}

export async function say(callId: number, text: string, now = new Date()): Promise<TurnResult> {
  const call = await prisma.call.findUnique({ where: { id: callId } });
  if (!call) throw new CallError("That call doesn't exist.");
  if (call.endedAt) throw new CallError("That call has ended.");
  const ctx = await loadContext({ now, callerPhone: call.channel === "phone" ? call.callerPhone : null });
  const state = { ...initialState(), ...(JSON.parse(call.state) as Partial<DeskState>) };
  let result = await step(state, text, ctx);

  const messages: PendingMessage[] = [];
  try {
    await prisma.$transaction(async (tx) => {
      // Check again inside the transaction, so two callers can't take the same time.
      for (const e of result.events) {
        if (e.type !== "booking.created" && e.type !== "booking.rescheduled") continue;
        const clash = await tx.booking.findFirst({
          where: { status: "Confirmed", start: { lt: e.end }, end: { gt: e.start }, ...(e.type === "booking.rescheduled" ? { NOT: { ref: e.ref } } : {}) },
        });
        if (clash) throw new SlotTaken();
      }
      await saveTurn(tx, callId, text, result, now, ctx, messages);
    });
  } catch (err) {
    if (!(err instanceof SlotTaken)) throw err;
    const retry: DeskState = { ...result.state, mode: state.mode, awaiting: "time", draft: { ...state.draft, time: undefined }, offered: [], ended: false };
    result = { reply: "I'm so sorry, someone has just taken that time. What other time would suit you?", state: retry, events: [], intent: "taken" };
    await prisma.$transaction(async (tx) => saveTurn(tx, callId, text, result, now, ctx, messages));
  }

  // Texts go out after the booking is saved.
  for (const m of messages) await deliver(m);

  const ended = result.state.ended;
  if (ended) await endCall(callId, now);
  return {
    callId,
    reply: result.reply,
    speech: toSpeech(result.reply),
    ended,
    card: cardFor(result.state, result.events, ctx),
    messages: messages.map((m) => ({ to: m.to, body: m.body })),
    events: result.events.map((e) => e.type),
  };
}

class SlotTaken extends Error {}

type PendingMessage = { id: number; to: string; body: string; booking: unknown };

async function saveTurn(tx: Prisma.TransactionClient, callId: number, text: string, result: Awaited<ReturnType<typeof step>>, now: Date, ctx: DeskContext, messages: PendingMessage[]) {
  const at = new Date(now.getTime() + 1);
  await tx.turn.create({ data: { callId, role: "caller", text: text.slice(0, 500), intent: result.intent, at: now } });
  await tx.turn.create({ data: { callId, role: "desk", text: result.reply, at } });
  const business = await tx.business.findFirst();
  for (const e of result.events) {
    if (e.type === "booking.created") {
      const b = await tx.booking.create({ data: { ref: e.ref, serviceId: e.serviceId, serviceName: e.serviceName, start: e.start, end: e.end, name: e.name, phone: e.phone, callId } });
      messages.push(await recordMessage(tx, b, "created", callId, ctx, business?.name, business?.phone));
    }
    if (e.type === "booking.rescheduled") {
      const b = await tx.booking.update({ where: { ref: e.ref }, data: { start: e.start, end: e.end } });
      messages.push(await recordMessage(tx, b, "rescheduled", callId, ctx, business?.name, business?.phone));
    }
    if (e.type === "booking.cancelled") {
      const b = await tx.booking.update({ where: { ref: e.ref }, data: { status: "Cancelled" } });
      messages.push(await recordMessage(tx, b, "cancelled", callId, ctx, business?.name, business?.phone));
    }
    if (e.type === "callback.requested") await tx.callback.create({ data: { callId, name: e.name, phone: formatPhone(e.phone), reason: e.reason, createdAt: now } });
  }
  const s = result.state;
  const all = await tx.call.findUnique({ where: { id: callId }, select: { callerName: true, callerPhone: true, events: true } });
  const log = [...parseEvents(all?.events ?? "[]"), ...result.events.filter((e) => e.type !== "call.ended")];
  await tx.call.update({
    where: { id: callId },
    data: {
      state: JSON.stringify(s),
      events: JSON.stringify(log),
      callerName: s.caller.name ?? all?.callerName ?? null,
      callerPhone: s.caller.phone ? formatPhone(s.caller.phone) : (all?.callerPhone ?? null),
    },
  });
}

async function recordMessage(
  tx: Prisma.TransactionClient,
  b: { id: number; ref: string; serviceName: string; start: Date; end: Date; name: string; phone: string },
  kind: "created" | "rescheduled" | "cancelled",
  callId: number,
  ctx: DeskContext,
  businessName?: string,
  businessPhone?: string,
): Promise<PendingMessage> {
  const body = confirmationText(kind, b, ctx.tz, businessName ?? ctx.businessName, businessPhone ?? "");
  const to = formatPhone(b.phone);
  const m = await tx.message.create({ data: { to, body, bookingId: b.id, callId, createdAt: ctx.now } });
  return { id: m.id, to, body, booking: { ref: b.ref, service: b.serviceName, start: b.start.toISOString(), end: b.end.toISOString(), name: b.name, status: kind } };
}

async function deliver(m: PendingMessage) {
  const status = await sendConfirmation({ to: m.to, message: m.body, booking: m.booking });
  if (status !== "Recorded") await prisma.message.update({ where: { id: m.id }, data: { status } });
}

export function parseEvents(json: string): DeskEvent[] {
  return (JSON.parse(json || "[]") as DeskEvent[]).map((e) => {
    const x = { ...e } as Record<string, unknown>;
    for (const k of ["start", "end", "previousStart"]) if (typeof x[k] === "string") x[k] = new Date(x[k] as string);
    return x as DeskEvent;
  });
}

/** Close a call: work out its outcome and write its summary. */
export async function endCall(callId: number, now = new Date()) {
  const call = await prisma.call.findUnique({ where: { id: callId } });
  if (!call || call.endedAt) return call;
  const events = parseEvents(call.events);
  const state = JSON.parse(call.state) as Partial<DeskState>;
  return prisma.call.update({
    where: { id: callId },
    data: {
      endedAt: now,
      outcome: outcomeOf(events),
      summary: summarize(events, { callerName: call.callerName ?? state.caller?.name, tz: appTimeZone() }),
      state: JSON.stringify({ ...state, ended: true }),
    },
  });
}

/** Close website calls left open (the caller closed the page without ending the call). */
export async function closeStaleCalls(now = new Date(), idleMinutes = 15) {
  const open = await prisma.call.findMany({ where: { endedAt: null }, include: { turns: { orderBy: { at: "desc" }, take: 1 } } });
  for (const c of open) {
    const last = c.turns[0]?.at ?? c.startedAt;
    if (now.getTime() - last.getTime() > idleMinutes * 60_000) await endCall(c.id, new Date(last.getTime() + 5_000));
  }
}

export { applyEvents };
