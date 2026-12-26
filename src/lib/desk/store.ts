// Runs calls against the database: loads the business's calendar and pages,
// passes each thing the caller says to the conversation engine, and saves the
// turns, bookings, call-backs and confirmation texts that come out of it.
// Everything a call needs between turns is in the database, so any server
// instance can take the next turn.
import { Prisma, type Business } from "@prisma/client";
import { prisma } from "../db";
import { applyEvents, capacityFull, greetingFor, initialState, step, toSpeech } from "./engine";
import { answerFromChunks, rephrase } from "./knowledge";
import { formatPhone } from "./parse";
import { confirmationText, sendConfirmation } from "./confirm";
import { profileFor } from "./profiles";
import { outcomeOf, summarize } from "./summary";
import { appTimeZone, parseHhmm, shortDay, toLocal, weekdayOf } from "./time";
import type { DeskContext, DeskEvent, DeskState, ExistingBooking, Rules } from "./types";
import { timeText } from "./wording";

type Db = Prisma.TransactionClient | typeof prisma;

/** A business by its slug ("salon"), or the first one when the slug is unknown. */
export async function businessBySlug(slug?: string | null, db: Db = prisma): Promise<Business | null> {
  const b = slug ? await db.business.findUnique({ where: { slug } }) : null;
  return b ?? db.business.findFirst({ orderBy: [{ sort: "asc" }, { id: "asc" }] });
}

export function rulesOfBusiness(b: Pick<Business, "kind"> | null | undefined): Rules {
  return profileFor(b?.kind).rules;
}

export async function loadContext(opts: { now?: Date; callerPhone?: string | null; db?: Db; business?: Business | null; slug?: string | null } = {}): Promise<DeskContext> {
  const db = opts.db ?? prisma;
  const now = opts.now ?? new Date();
  const business = opts.business ?? (await businessBySlug(opts.slug, db));
  const businessId = business?.id ?? -1;
  const [services, hours, bookings, chunks] = await Promise.all([
    db.service.findMany({ where: { businessId, active: true }, orderBy: [{ sort: "asc" }, { id: "asc" }] }),
    db.openingHours.findMany({ where: { businessId } }),
    db.booking.findMany({ where: { businessId, end: { gte: new Date(now.getTime() - 86_400_000) } } }),
    db.chunk.findMany({ where: { source: { businessId } }, include: { source: { select: { title: true } } } }),
  ]);
  const name = business?.spokenName ?? "the front desk";
  const knowledge = chunks.map((c) => ({ heading: c.heading, text: c.text, sourceTitle: c.source.title }));
  return {
    now,
    tz: appTimeZone(),
    rules: rulesOfBusiness(business),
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

function parseDetails(json: string | null | undefined): Record<string, string> {
  try {
    const v = JSON.parse(json || "{}") as unknown;
    return v && typeof v === "object" ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function toExisting(b: { id: number; ref: string; serviceName: string; start: Date; end: Date; name: string; phone: string; status: string; partySize?: number | null; details?: string | null }): ExistingBooking {
  return {
    id: b.id,
    ref: b.ref,
    serviceName: b.serviceName,
    start: b.start,
    end: b.end,
    name: b.name,
    phone: b.phone,
    status: b.status === "Cancelled" ? "Cancelled" : "Confirmed",
    partySize: b.partySize ?? null,
    details: parseDetails(b.details),
  };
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
  /** "4 guests". */
  party?: string;
  address?: string;
  /** Choice details and priority, by key: { stylist: "Maya" }. */
  extras?: Record<string, string>;
};

const guests = (n?: number | null) => (n ? `${n} guest${n === 1 ? "" : "s"}` : undefined);

export function cardFor(state: DeskState, events: DeskEvent[], ctx: DeskContext): Card {
  const rules = ctx.rules ?? rulesOfBusiness(null);
  // A home visit's length is its arrival window, so the card shows no minutes.
  const windows = rules.scheduling.type === "windows";
  const done = [...events].reverse().find((e) => e.type === "booking.created" || e.type === "booking.rescheduled" || e.type === "booking.cancelled");
  if (done) {
    const l = toLocal(done.start, ctx.tz);
    const existing = ctx.bookings.find((b) => b.ref === done.ref);
    const details = ("details" in done && done.details) || existing?.details || {};
    const { address, ...extras } = details;
    const party = ("partySize" in done && done.partySize) || existing?.partySize;
    const base = { service: done.serviceName, day: shortDay(l.day), time: timeText(l.minutes, rules), name: done.name, phone: formatPhone(done.phone), ref: done.ref, party: guests(party), address, extras };
    if (done.type === "booking.cancelled") return { status: "cancelled", ...base };
    const svc = ctx.services.find((s) => s.name === done.serviceName);
    return { status: done.type === "booking.created" ? "confirmed" : "rescheduled", ...base, minutes: windows ? undefined : svc?.minutes, price: svc?.price };
  }
  if (state.mode !== "booking" && !(state.mode === "reschedule" && state.target?.verified)) return { status: "empty" };
  const d = state.draft;
  const svc = ctx.services.find((s) => s.id === d.serviceId);
  return {
    status: "collecting",
    service: svc?.name,
    minutes: windows ? undefined : svc?.minutes,
    price: svc?.price,
    day: d.day ? shortDay(d.day) : undefined,
    time: d.time !== undefined ? timeText(d.time, rules) : undefined,
    name: d.name,
    phone: d.phone ? formatPhone(d.phone) : undefined,
    ref: state.mode === "reschedule" ? state.target?.ref : undefined,
    party: guests(d.party),
    address: d.address,
    extras: d.extras,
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

export class CallError extends Error {}

export async function startCall(opts: { channel: "web" | "phone"; externalId?: string; callerPhone?: string | null; now?: Date; business?: string | null }) {
  const now = opts.now ?? new Date();
  await closeStaleCalls(now);
  const business = await businessBySlug(opts.business);
  if (!business) throw new CallError("The front desk isn't set up yet.");
  const ctx = await loadContext({ now, callerPhone: opts.callerPhone, business });
  const reply = greetingFor(ctx, business.greeting);
  const call = await prisma.call.create({
    data: {
      businessId: business.id,
      channel: opts.channel,
      externalId: opts.externalId,
      startedAt: now,
      callerPhone: opts.callerPhone ? formatPhone(opts.callerPhone) : null,
      afterHours: isAfterHours(now, ctx),
      state: JSON.stringify(initialState()),
      turns: { create: { role: "desk", text: reply, at: now } },
    },
  });
  return { callId: call.id, reply, speech: toSpeech(reply), business: business.slug };
}

/** The hour a quota counts in, e.g. "2026-12-26T10". */
function hourBucket(now: Date) {
  return now.toISOString().slice(0, 13);
}

/**
 * Counts one more thing created by a visitor (an IP address or a phone
 * number) this hour, and says whether it's within `max`. Kept in the
 * database, so the limit holds across server instances.
 */
export async function takeQuota(key: string, max: number, now = new Date()) {
  const bucket = hourBucket(now);
  const bump = () => prisma.quota.upsert({ where: { key_bucket: { key, bucket } }, create: { key, bucket, count: 1 }, update: { count: { increment: 1 } } });
  // Two first requests at the same moment can both try to create the row; the second then just counts.
  const q = await bump().catch((err) => (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002" ? bump() : Promise.reject(err)));
  return q.count <= max;
}

/** Limits for one visitor per hour, on a public demo. */
export const LIMITS = { callsPerHour: 30, bookingsPerHour: 8 };

export async function say(callId: number, text: string, now = new Date(), opts: { visitor?: string } = {}): Promise<TurnResult> {
  const call = await prisma.call.findUnique({ where: { id: callId }, include: { business: true } });
  if (!call) throw new CallError("That call doesn't exist.");
  if (call.endedAt) throw new CallError("That call has ended.");
  const ctx = await loadContext({ now, callerPhone: call.channel === "phone" ? call.callerPhone : null, business: call.business });
  const rules = ctx.rules!;
  const state = { ...initialState(), ...(JSON.parse(call.state) as Partial<DeskState>) };
  let result = await step(state, text, ctx);

  // A visitor may only make so many bookings an hour.
  if (opts.visitor && result.events.some((e) => e.type === "booking.created") && !(await takeQuota(`book:${opts.visitor}`, LIMITS.bookingsPerHour, now))) {
    result = {
      reply: "I'm sorry, this demo has taken the most bookings it can from you for now. Please try again in an hour. Is there anything else I can help with?",
      state: { ...state, awaiting: "anythingElse", mode: "idle" },
      events: [],
      intent: "limit",
    };
  }

  // A new reference must be unique among all bookings, not only the recent ones the engine saw.
  for (const e of result.events) {
    if (e.type !== "booking.created") continue;
    const prefix = e.ref.split("-")[0];
    let ref = e.ref;
    for (let i = 0; i < 20 && (await prisma.booking.findUnique({ where: { ref }, select: { id: true } })); i++) ref = `${prefix}-${1000 + Math.floor(Math.random() * 9000)}`;
    if (ref !== e.ref) {
      result = { ...result, reply: result.reply.replace(e.ref, ref) };
      e.ref = ref;
    }
  }

  const messages: PendingMessage[] = [];
  const save = async (r: typeof result) => {
    messages.length = 0;
    await prisma.$transaction(
      async (tx) => {
        // Check again inside the transaction, so two callers can't take the same time.
        for (const e of r.events) {
          if (e.type !== "booking.created" && e.type !== "booking.rescheduled") continue;
          const around = await tx.booking.findMany({ where: { businessId: call.businessId, status: "Confirmed", start: { lt: e.end }, end: { gt: e.start } } });
          const mine = e.type === "booking.rescheduled" ? around.find((b) => b.ref === e.ref) : undefined;
          const need = {
            party: e.type === "booking.created" ? e.partySize : (mine?.partySize ?? undefined),
            staff: e.details?.stylist,
            urgent: !!e.details?.priority,
          };
          if (capacityFull(e.start, e.end, need, around.map(toExisting), rules, e.type === "booking.rescheduled" ? e.ref : undefined)) throw new SlotTaken();
        }
        await saveTurn(tx, call.businessId, callId, text, r, now, ctx, messages);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  };
  const serialization = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034";
  try {
    // Postgres may stop a transaction that ran alongside another one; try it once more before giving up.
    await save(result).catch((err) => (serialization(err) ? save(result) : Promise.reject(err)));
  } catch (err) {
    const conflict = err instanceof SlotTaken || serialization(err) || (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002");
    if (!conflict) throw err;
    const retry: DeskState = { ...result.state, mode: state.mode, awaiting: "time", draft: { ...state.draft, time: undefined }, offered: [], ended: false };
    result = { reply: "I'm so sorry, someone has just taken that time. What other time would suit you?", state: retry, events: [], intent: "taken" };
    await save(result);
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

async function saveTurn(tx: Prisma.TransactionClient, businessId: number, callId: number, text: string, result: Awaited<ReturnType<typeof step>>, now: Date, ctx: DeskContext, messages: PendingMessage[]) {
  const at = new Date(now.getTime() + 1);
  await tx.turn.createMany({
    data: [
      { callId, role: "caller", text: text.slice(0, 500), intent: result.intent, at: now },
      { callId, role: "desk", text: result.reply, at },
    ],
  });
  const business = await tx.business.findUnique({ where: { id: businessId } });
  for (const e of result.events) {
    if (e.type === "booking.created") {
      const b = await tx.booking.create({
        data: { businessId, ref: e.ref, serviceId: e.serviceId, serviceName: e.serviceName, start: e.start, end: e.end, name: e.name, phone: e.phone, partySize: e.partySize ?? null, details: JSON.stringify(e.details ?? {}), callId },
      });
      messages.push(await recordMessage(tx, b, "created", callId, ctx, business?.name, business?.phone));
    }
    if (e.type === "booking.rescheduled") {
      const b = await tx.booking.update({ where: { ref: e.ref }, data: { start: e.start, end: e.end, ...(e.details ? { details: JSON.stringify(e.details) } : {}) } });
      messages.push(await recordMessage(tx, b, "rescheduled", callId, ctx, business?.name, business?.phone));
    }
    if (e.type === "booking.cancelled") {
      const b = await tx.booking.update({ where: { ref: e.ref }, data: { status: "Cancelled" } });
      messages.push(await recordMessage(tx, b, "cancelled", callId, ctx, business?.name, business?.phone));
    }
    if (e.type === "callback.requested") await tx.callback.create({ data: { businessId, callId, name: e.name, phone: formatPhone(e.phone), reason: e.reason, createdAt: now } });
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
  b: { id: number; businessId: number; ref: string; serviceName: string; start: Date; end: Date; name: string; phone: string; partySize: number | null; details: string },
  kind: "created" | "rescheduled" | "cancelled",
  callId: number,
  ctx: DeskContext,
  businessName?: string,
  businessPhone?: string,
): Promise<PendingMessage> {
  const body = confirmationText(kind, b, ctx.tz, businessName ?? ctx.businessName, businessPhone ?? "", ctx.rules);
  const to = formatPhone(b.phone);
  const m = await tx.message.create({ data: { businessId: b.businessId, to, body, bookingId: b.id, callId, createdAt: ctx.now } });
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
  const call = await prisma.call.findUnique({ where: { id: callId }, include: { business: { select: { kind: true } } } });
  if (!call || call.endedAt) return call;
  const events = parseEvents(call.events);
  const state = JSON.parse(call.state) as Partial<DeskState>;
  return prisma.call.update({
    where: { id: callId },
    data: {
      endedAt: now,
      outcome: outcomeOf(events),
      summary: summarize(events, { callerName: call.callerName ?? state.caller?.name, tz: appTimeZone(), rules: rulesOfBusiness(call.business) }),
      state: JSON.stringify({ ...state, ended: true }),
    },
  });
}

/** Close website calls left open (the caller closed the page without ending the call). */
export async function closeStaleCalls(now = new Date(), idleMinutes = 15) {
  const open = await prisma.call.findMany({ where: { endedAt: null, startedAt: { lt: new Date(now.getTime() - idleMinutes * 60_000) } }, include: { turns: { orderBy: { at: "desc" }, take: 1 } }, take: 50 });
  for (const c of open) {
    const last = c.turns[0]?.at ?? c.startedAt;
    if (now.getTime() - last.getTime() > idleMinutes * 60_000) await endCall(c.id, new Date(last.getTime() + 5_000));
  }
}

export { applyEvents };
