// A clinic context for engine tests, with a fixed "now" and an in-memory calendar.
import { answerFromChunks } from "@/lib/desk/knowledge";
import { applyEvents, initialState, step } from "@/lib/desk/engine";
import { CLINIC, HOURS, KNOWLEDGE, SERVICES } from "@/lib/desk/clinic";
import { profileFor } from "@/lib/desk/profiles";
import { chunkText } from "@/lib/desk/search";
import { parseHhmm, zonedToUtc } from "@/lib/desk/time";
import type { DeskContext, DeskEvent, DeskState, ExistingBooking } from "@/lib/desk/types";

export const TZ = "America/Toronto";
/** Wednesday 23 December 2026, 10:00 in Toronto. */
export const NOW = zonedToUtc("2026-12-23", 10 * 60, TZ);

const chunks = KNOWLEDGE.flatMap((k) => chunkText(k.text).map((c) => ({ ...c, sourceTitle: k.title })));

export function seq(values: number[]) {
  let i = 0;
  return () => values[i++ % values.length];
}

export function makeCtx(over: Partial<DeskContext> = {}): DeskContext {
  return {
    now: NOW,
    tz: TZ,
    businessName: CLINIC.spokenName,
    services: SERVICES.map((s, i) => ({ id: i + 1, ...s })),
    hours: HOURS.map((h) => (h ? { open: parseHhmm(h.open), close: parseHhmm(h.close) } : null)),
    bookings: [],
    answer: (q, prev) => answerFromChunks(q, prev, chunks),
    minNoticeMinutes: 60,
    refPrefix: "LK",
    random: seq([0.3801, 0.52, 0.77, 0.11]),
    ...over,
  };
}

/** A context for any kind of business, with its own services, hours, pages and rules. */
export function makeCtxFor(key: string, over: Partial<DeskContext> = {}): DeskContext {
  const p = profileFor(key);
  const pchunks = p.knowledge.flatMap((k) => chunkText(k.text).map((c) => ({ ...c, sourceTitle: k.title })));
  return makeCtx({
    businessName: p.business.spokenName,
    services: p.services.map((s, i) => ({ id: i + 1, ...s })),
    hours: p.hours.map((h) => (h ? { open: parseHhmm(h.open), close: parseHhmm(h.close) } : null)),
    answer: (q, prev) => answerFromChunks(q, prev, pchunks),
    minNoticeMinutes: p.business.minNoticeMinutes,
    refPrefix: p.business.refPrefix,
    rules: p.rules,
    ...over,
  });
}

export function booking(ref: string, day: string, time: string, minutes: number, extra: Partial<ExistingBooking> = {}): ExistingBooking {
  const start = zonedToUtc(day, parseHhmm(time), TZ);
  return { ref, serviceName: "Sports massage", start, end: new Date(start.getTime() + minutes * 60_000), name: "Priya Shah", phone: "4165550199", status: "Confirmed", ...extra };
}

/** Run a whole conversation; returns every reply, the final state and all events. */
export async function talk(lines: string[], ctx = makeCtx(), start: DeskState = initialState()) {
  let state = start;
  const replies: string[] = [];
  const events: DeskEvent[] = [];
  for (const line of lines) {
    const r = await step(state, line, ctx);
    state = r.state;
    replies.push(r.reply);
    events.push(...r.events);
    applyEvents(ctx.bookings, r.events);
  }
  return { replies, state, events, last: replies[replies.length - 1], ctx };
}
