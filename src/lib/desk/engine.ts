// The front desk's conversation: one call to `step` per thing the caller says.
// It works out what they want, asks for one missing detail at a time, checks
// the calendar, and books, moves or cancels appointments. It never needs an AI
// service, so every decision is predictable and tested.
import { asksForDetail, detectIntent, dontKnow, isAbort, type Intent, yesNo } from "./intent";
import { findName, findPhone, findRef, findService, firstName, formatPhone, normalize, parseDate, parseTime, samePhone, stripRef, type TimeAsk } from "./parse";
import { addDays, daysBetween, spokenDay, spokenTime, spokenWhen, toLocal, weekdayOf, WEEKDAYS, zonedToUtc } from "./time";
import type { Awaiting, DeskContext, DeskEvent, DeskState, ExistingBooking, ServiceInfo, Slot, StepResult } from "./types";

export { initialState } from "./types";

const MAX_DAYS_AHEAD = 60;

// ---------------------------------------------------------------- calendar

function widestHours(ctx: DeskContext): [number, number] {
  const open = ctx.hours.filter(Boolean) as { open: number; close: number }[];
  if (!open.length) return [8 * 60, 19 * 60];
  return [Math.min(...open.map((h) => h.open)), Math.max(...open.map((h) => h.close))];
}

export type SlotProblem = "closed" | "beforeOpen" | "afterClose" | "past" | "notice" | "taken" | "tooFar";

export function slotProblem(day: string, time: number, minutes: number, ctx: DeskContext, ignoreRef?: string): SlotProblem | null {
  const hours = ctx.hours[weekdayOf(day)];
  if (!hours) return "closed";
  if (time < hours.open) return "beforeOpen";
  if (time + minutes > hours.close) return "afterClose";
  const start = zonedToUtc(day, time, ctx.tz);
  const end = new Date(start.getTime() + minutes * 60_000);
  if (start.getTime() <= ctx.now.getTime()) return "past";
  if (start.getTime() - ctx.now.getTime() < (ctx.minNoticeMinutes ?? 60) * 60_000) return "notice";
  if (daysBetween(toLocal(ctx.now, ctx.tz).day, day) > MAX_DAYS_AHEAD) return "tooFar";
  const clash = ctx.bookings.some((b) => b.status === "Confirmed" && b.ref !== ignoreRef && start < b.end && end > b.start);
  return clash ? "taken" : null;
}

/** Free start times on a day between `from` and `to` (minutes), every `step` minutes. */
export function freeTimes(day: string, minutes: number, ctx: DeskContext, from = 0, to = 24 * 60, ignoreRef?: string, step = 30) {
  const hours = ctx.hours[weekdayOf(day)];
  if (!hours) return [];
  const out: number[] = [];
  const first = Math.ceil(Math.max(from, hours.open) / step) * step;
  for (let t = first; t + minutes <= hours.close && t < to; t += step) if (!slotProblem(day, t, minutes, ctx, ignoreRef)) out.push(t);
  return out;
}

/** The nearest free times to the one asked for: the same day first, then the next open days. */
export function alternatives(day: string, desired: number, minutes: number, ctx: DeskContext, ignoreRef?: string, count = 3): Slot[] {
  const same = freeTimes(day, minutes, ctx, 0, 24 * 60, ignoreRef);
  if (same.length) {
    const picks = same
      .map((t) => ({ t, d: Math.abs(t - desired) + (t < desired ? 1 : 0) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, count)
      .map((x) => ({ day, time: x.t }))
      .sort((a, b) => a.time - b.time);
    // Only one time left that day: add the nearest times on the next open day too.
    if (picks.length === 1 && count > 1) return [...picks, ...alternatives(firstOpenDay(addDays(day, 1), ctx), desired, minutes, ctx, ignoreRef, count - 1).filter((s) => s.day !== day)];
    return picks;
  }
  for (let i = 1; i <= 14; i++) {
    const next = addDays(day, i);
    const times = freeTimes(next, minutes, ctx, 0, 24 * 60, ignoreRef);
    if (times.length) {
      return times
        .map((t) => ({ t, d: Math.abs(t - desired) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, count)
        .map((x) => ({ day: next, time: x.t }))
        .sort((a, b) => a.time - b.time);
    }
  }
  return [];
}

/** A spread of free times on a day (earliest, middle, latest) to suggest. */
function suggestions(day: string, minutes: number, ctx: DeskContext, from = 0, to = 24 * 60, ignoreRef?: string): Slot[] {
  const times = freeTimes(day, minutes, ctx, from, to, ignoreRef);
  if (times.length <= 3) return times.map((time) => ({ day, time }));
  const picks = [times[0], times[Math.floor(times.length / 2)], times[times.length - 1]];
  return picks.map((time) => ({ day, time }));
}

function firstOpenDay(from: string, ctx: DeskContext) {
  for (let i = 0; i < 14; i++) {
    const d = addDays(from, i);
    if (ctx.hours[weekdayOf(d)]) return d;
  }
  return from;
}

// ---------------------------------------------------------------- speaking

function list(items: string[], joiner = "or") {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} ${joiner} ${items[items.length - 1]}`;
}

function today(ctx: DeskContext) {
  return toLocal(ctx.now, ctx.tz).day;
}

function dayLabel(day: string, ctx: DeskContext) {
  const t = today(ctx);
  if (day === t) return "today";
  if (day === addDays(t, 1)) return `tomorrow, ${spokenDay(day)}`;
  return spokenDay(day);
}

function onDay(day: string, ctx: DeskContext) {
  const label = dayLabel(day, ctx);
  return label === "today" || label.startsWith("tomorrow") ? label : `on ${label}`;
}

/** "4 PM, 4:30 PM or 6 PM on Monday, December 29". */
export function offerText(slots: Slot[], ctx: DeskContext) {
  const days = [...new Set(slots.map((s) => s.day))];
  return days.map((d) => `${list(slots.filter((s) => s.day === d).map((s) => spokenTime(s.time)))} ${onDay(d, ctx)}`).join(", or ");
}

function withArticle(name: string) {
  const n = name.toLowerCase();
  if (/needling$/.test(n)) return n;
  return `${/^[aeiou]/.test(n) ? "an" : "a"} ${n}`;
}

export function hoursText(ctx: DeskContext) {
  const groups: { from: number; to: number; open: number; close: number }[] = [];
  const order = [1, 2, 3, 4, 5, 6, 0];
  for (const d of order) {
    const h = ctx.hours[d];
    if (!h) continue;
    const last = groups[groups.length - 1];
    if (last && last.open === h.open && last.close === h.close && order.indexOf(last.to) === order.indexOf(d) - 1) last.to = d;
    else groups.push({ from: d, to: d, open: h.open, close: h.close });
  }
  const parts = groups.map((g) => `${g.from === g.to ? WEEKDAYS[g.from] : `${WEEKDAYS[g.from]} to ${WEEKDAYS[g.to]}`}, ${spokenTime(g.open)} to ${spokenTime(g.close)}`);
  const closed = order.filter((d) => !ctx.hours[d]).map((d) => `${WEEKDAYS[d]}s`);
  const joined = parts.length > 1 ? `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}` : parts.join("");
  return `We're open ${joined}.${closed.length ? ` We're closed on ${list(closed, "and")}.` : ""}`;
}

/** When the clinic next opens, or null if it is open now. */
export function nextOpening(ctx: DeskContext): Slot | null {
  const { day, minutes } = toLocal(ctx.now, ctx.tz);
  const h = ctx.hours[weekdayOf(day)];
  if (h && minutes >= h.open && minutes < h.close) return null;
  if (h && minutes < h.open) return { day, time: h.open };
  for (let i = 1; i <= 7; i++) {
    const d = addDays(day, i);
    const hh = ctx.hours[weekdayOf(d)];
    if (hh) return { day: d, time: hh.open };
  }
  return null;
}

/** For speech: phone numbers and references read out digit by digit. Captions keep the written form. */
export function toSpeech(text: string) {
  return text
    .replace(/\b(\d{3})-(\d{3})-(\d{4})\b/g, (_m, a: string, b: string, c: string) => `${a.split("").join(" ")}, ${b.split("").join(" ")}, ${c.split("").join(" ")}`)
    .replace(/\b([A-Z]{2})-(\d{4})\b/g, (_m, p: string, d: string) => `${p.split("").join(" ")}, ${d.split("").join(" ")}`)
    .replace(/\bending in (\d{4})\b/g, (_m, d: string) => `ending in ${d.split("").join(" ")}`);
}

// ---------------------------------------------------------------- helpers

function service(ctx: DeskContext, id?: number) {
  return ctx.services.find((s) => s.id === id);
}

function makeRef(ctx: DeskContext) {
  const rand = ctx.random ?? Math.random;
  const prefix = ctx.refPrefix ?? "LK";
  for (let i = 0; i < 200; i++) {
    const ref = `${prefix}-${1000 + Math.floor(rand() * 9000)}`;
    if (!ctx.bookings.some((b) => b.ref === ref)) return ref;
  }
  return `${prefix}-${Date.now() % 10000}`;
}

function upcoming(ctx: DeskContext) {
  return ctx.bookings.filter((b) => b.status === "Confirmed" && b.start.getTime() > ctx.now.getTime());
}

function bookingFor(ref: string, ctx: DeskContext) {
  return upcoming(ctx).find((b) => b.ref.toUpperCase() === ref.toUpperCase());
}

function nameMatches(said: string, booked: string) {
  const a = said.toLowerCase().trim();
  const b = booked.toLowerCase().trim();
  return !!a && (a === b || firstName(a) === firstName(b));
}

function bookingWhen(b: ExistingBooking, ctx: DeskContext) {
  const l = toLocal(b.start, ctx.tz);
  return spokenWhen(l.day, l.minutes, today(ctx));
}

/** Clean up what the caller said a call-back is about. */
function reasonFrom(text: string) {
  const m = /\b(?:about|regarding|re|concerning|because)\s+(.+)/i.exec(text);
  const r = (m ? m[1] : text).trim().replace(/[.?!]+$/, "");
  return r.length > 160 ? `${r.slice(0, 157)}...` : r;
}

type Found = { service: ServiceInfo | null; day: string | null; time: TimeAsk | null; name: string | null; phone: string | null; ref: string | null };

function extract(text: string, state: DeskState, ctx: DeskContext): Found {
  const prefix = ctx.refPrefix ?? "LK";
  const awaiting = state.awaiting;
  const ref = findRef(text, prefix, awaiting === "ref");
  const phone = findPhone(stripRef(text, prefix));
  const bare = awaiting === "time" || awaiting === "pickAlt" || awaiting === "change";
  return {
    service: findService(text, ctx.services),
    day: parseDate(text, today(ctx)),
    time: awaiting === "ref" || awaiting === "phone" || awaiting === "lookupPhone" || awaiting === "verify" ? null : parseTime(text, { bare, window: widestHours(ctx) }),
    name: findName(text, awaiting === "name" || awaiting === "lookupName" || (awaiting === "verify" && !phone)),
    phone,
    ref,
  };
}

// ---------------------------------------------------------------- questions

const PRICE = /\b(price|prices|pricing|cost|costs|how much|fee|fees|charge|rate|rates)\b/;
const HOURS = /\b(hours|open|opening|close|closing|closed)\b/;
const SERVICES = /\b(what (services|treatments|kind of|types? of)|what do you (offer|do|treat|have)|which services|services do you|treatments do you|list of services)\b/;

async function answerQuestion(text: string, state: DeskState, ctx: DeskContext): Promise<{ text: string; topic: string } | null> {
  const t = normalize(text);
  const svc = findService(text, ctx.services);
  if (PRICE.test(t) && !/\b(cancel|cancellation|late|no show|missed|parking)\b/.test(t)) {
    if (svc) return { text: `${withArticle(svc.name).replace(/^./, (c) => c.toUpperCase())} is ${svc.minutes} minutes and costs $${svc.price}.`, topic: "Prices" };
    if (!/\b(insurance|parking)\b/.test(t))
      return { text: `${list(ctx.services.map((s, i) => `${i === 0 ? withArticle(s.name).replace(/^./, (c) => c.toUpperCase()) : withArticle(s.name)} is $${s.price}`), "and")}.`, topic: "Prices" };
  }
  // Holidays are only in the clinic's own pages.
  if (/\b(holiday|holidays|christmas|new year|new year's|boxing day|thanksgiving|easter|long weekend|stat)\b/.test(t)) {
    const a = await ctx.answer(text, state.lastQuestion ?? "");
    if (a) return a;
  }
  if (HOURS.test(t) && !/\b(parking|park)\b/.test(t)) {
    const day = parseDate(text, today(ctx));
    if (day) {
      const h = ctx.hours[weekdayOf(day)];
      const label = dayLabel(day, ctx);
      const open = label === "today" ? "Today" : `On ${label}`;
      return {
        text: h
          ? `${open}, we're open ${spokenTime(h.open)} to ${spokenTime(h.close)}.`
          : `Sorry, we're closed ${label === "today" ? "today" : `on ${WEEKDAYS[weekdayOf(day)]}s`}. ${hoursText(ctx)}`,
        topic: "Opening hours",
      };
    }
    return { text: hoursText(ctx), topic: "Opening hours" };
  }
  if (SERVICES.test(t)) {
    return { text: `We offer ${list(ctx.services.map((s) => withArticle(s.name)))}.`, topic: "Services" };
  }
  const a = await ctx.answer(text, state.lastQuestion ?? "");
  return a;
}

// ---------------------------------------------------------------- the conversation

type Out = { reply: string; events: DeskEvent[] };

function prompt(awaiting: Awaiting, state: DeskState, ctx: DeskContext, again = false): string {
  const d = state.draft;
  switch (awaiting) {
    case "service":
      return again
        ? `Which service is it for? It can be ${list(ctx.services.map((s) => withArticle(s.name)))}.`
        : `Which service would you like? We offer ${list(ctx.services.map((s) => withArticle(s.name)))}.`;
    case "date":
      return again ? "Which day would you like to come in? For example, tomorrow or next Monday." : "What day would suit you?";
    case "time":
      return d.day ? `What time works for you ${onDay(d.day, ctx)}?` : "What time works for you?";
    case "pickAlt":
      return state.offered.length ? `Would ${offerText(state.offered, ctx)} work for you?` : "What time would you like instead?";
    case "name":
      return again ? "Could you tell me your name again?" : "Can I take your name, please?";
    case "phone":
      return again ? "What's the best phone number for you? You can say it digit by digit." : "What's the best phone number to reach you?";
    case "callerPhone":
      return `Shall I use the number you're calling from, ending in ${(ctx.callerPhone ?? "").replace(/\D/g, "").slice(-4)}?`;
    case "confirm":
      return state.mode === "reschedule" ? "Shall I go ahead and move it?" : "Shall I book it?";
    case "change":
      return "What would you like to change?";
    case "ref":
      return again ? "What's the booking reference? It's L K followed by four digits." : "What's your booking reference? It starts with L K.";
    case "verify":
      return again ? "Could you tell me the phone number on the booking?" : "To keep your booking safe, can you tell me the phone number or the name on the booking?";
    case "lookupPhone":
      return "What's the phone number the booking was made with?";
    case "lookupName":
      return "And the name on the booking?";
    case "cancelConfirm":
      return "Would you like me to cancel it?";
    case "reason":
      return "And what's it about?";
    case "callbackOffer":
      return "Would you like someone from the team to call you back?";
    case "offerBook":
      return "Would you like me to book one for you?";
    case "anythingElse":
      return "Is there anything else I can help with?";
    default:
      return "How can I help you today?";
  }
}

function set(state: DeskState, awaiting: Awaiting) {
  state.awaiting = awaiting;
  if (awaiting !== "pickAlt" && awaiting !== "time") state.offered = [];
}

function ending(ctx: DeskContext) {
  return `Thanks for calling ${ctx.businessName}. Have a lovely day!`;
}

/**
 * Moves a booking (new or being moved) forward: checks what's missing or
 * wrong and asks for the next thing. `lead` is said first.
 */
function advance(state: DeskState, ctx: DeskContext, lead = ""): Out {
  const d = state.draft;
  const say = (text: string) => ({ reply: `${lead}${lead && !lead.endsWith(" ") ? " " : ""}${text}`.trim(), events: [] as DeskEvent[] });
  const svc = service(ctx, d.serviceId);
  const ignore = state.mode === "reschedule" ? state.target?.ref : undefined;

  if (!svc) {
    let note = "";
    if (d.day && !ctx.hours[weekdayOf(d.day)]) {
      note = `Sorry, we're closed on ${WEEKDAYS[weekdayOf(d.day)]}s, but I can find you another day. `;
      d.day = undefined;
      d.time = undefined;
    }
    set(state, "service");
    return say(`${note}${prompt("service", state, ctx)}`);
  }
  if (!d.day) {
    set(state, "date");
    return say(prompt("date", state, ctx));
  }
  const hours = ctx.hours[weekdayOf(d.day)];
  if (!hours) {
    const next = firstOpenDay(d.day, ctx);
    const alts = alternatives(next, d.time ?? state.range?.from ?? 9 * 60, svc.minutes, ctx, ignore);
    const closedDay = WEEKDAYS[weekdayOf(d.day)];
    d.day = undefined;
    d.time = undefined;
    if (!alts.length) {
      set(state, "date");
      return say(`Sorry, we're closed on ${closedDay}s. Which other day would suit you?`);
    }
    state.offered = alts;
    set(state, "pickAlt");
    return say(`Sorry, we're closed on ${closedDay}s. The nearest free times are ${offerText(alts, ctx)}. ${state.offered.length === 1 ? "Would that work?" : "Would one of those work?"}`);
  }
  if (d.time === undefined) {
    if (state.range) {
      const r = state.range;
      const earliest = r.label === "earliest";
      const inRange = earliest ? freeTimes(d.day, svc.minutes, ctx, 0, 24 * 60, ignore).slice(0, 3).map((time) => ({ day: d.day!, time })) : suggestions(d.day, svc.minutes, ctx, r.from, r.to, ignore);
      state.range = undefined;
      if (inRange.length) {
        state.offered = inRange;
        set(state, "pickAlt");
        const label = earliest ? "The earliest I have" : `${r.label.startsWith("after") ? `After ${spokenTime(r.from)}` : r.label.startsWith("before") ? `Before ${spokenTime(r.to)}` : r.label.replace(/^./, (c) => c.toUpperCase())} ${onDay(d.day, ctx)}, I have`;
        return say(earliest ? `${label} ${onDay(d.day, ctx)} is ${offerText(inRange, ctx).replace(` ${onDay(d.day, ctx)}`, "")}. Which would you like?` : `${label} ${offerText(inRange, ctx).replace(` ${onDay(d.day, ctx)}`, "")}. Which would you like?`);
      }
      const alts = alternatives(d.day, r.from, svc.minutes, ctx, ignore);
      if (alts.length) {
        state.offered = alts;
        set(state, "pickAlt");
        return say(`Sorry, nothing's free ${r.label.startsWith("after") || r.label.startsWith("before") ? "then" : r.label} ${onDay(d.day, ctx)}. I could do ${offerText(alts, ctx)}. ${state.offered.length === 1 ? "Would that work?" : "Would one of those work?"}`);
      }
    }
    const options = suggestions(d.day, svc.minutes, ctx, 0, 24 * 60, ignore);
    if (!options.length) {
      const alts = alternatives(d.day, 9 * 60, svc.minutes, ctx, ignore);
      const full = dayLabel(d.day, ctx);
      d.day = undefined;
      if (!alts.length) {
        set(state, "date");
        return say(`Sorry, ${full} is fully booked. Which other day would suit you?`);
      }
      state.offered = alts;
      set(state, "pickAlt");
      return say(`Sorry, ${full === "today" ? "today" : full} is fully booked. The next free times are ${offerText(alts, ctx)}. ${state.offered.length === 1 ? "Would that work?" : "Would one of those work?"}`);
    }
    state.offered = options;
    set(state, "time");
    return say(`What time works for you ${onDay(d.day, ctx)}? I have ${offerText(options, ctx).replace(` ${onDay(d.day, ctx)}`, "")} free.`);
  }

  const problem = slotProblem(d.day, d.time, svc.minutes, ctx, ignore);
  if (problem) {
    const asked = spokenTime(d.time);
    const alts = alternatives(d.day, d.time, svc.minutes, ctx, ignore);
    const why =
      problem === "taken"
        ? `Sorry, ${asked} ${onDay(d.day, ctx)} is already taken.`
        : problem === "beforeOpen"
          ? `Sorry, we open at ${spokenTime(hours.open)} ${onDay(d.day, ctx)}.`
          : problem === "afterClose"
            ? `Sorry, we close at ${spokenTime(hours.close)} ${onDay(d.day, ctx)}, so the latest ${withArticle(svc.name)} can start is ${spokenTime(hours.close - svc.minutes)}.`
            : problem === "past"
              ? `Sorry, ${asked} today has already passed.`
              : problem === "notice"
                ? `Sorry, ${asked} is a little too soon for us to fit you in.`
                : "Sorry, we can only book up to two months ahead.";
    d.time = undefined;
    if (problem === "tooFar") {
      d.day = undefined;
      set(state, "date");
      return say(`${why} Which day would suit you?`);
    }
    if (!alts.length) {
      d.day = undefined;
      set(state, "date");
      return say(`${why} I don't have anything free in the next two weeks. Which other day would suit you?`);
    }
    state.offered = alts;
    set(state, "pickAlt");
    return say(`${why} I have ${offerText(alts, ctx)}. ${state.offered.length === 1 ? "Would that work?" : "Would one of those work?"}`);
  }

  if (state.mode === "reschedule") {
    const b = state.target ? bookingFor(state.target.ref, ctx) : undefined;
    set(state, "confirm");
    return say(`So I'll move your ${svc.name.toLowerCase()} from ${b ? bookingWhen(b, ctx) : "its current time"} to ${spokenWhen(d.day, d.time, today(ctx))}. Shall I go ahead?`);
  }

  if (!d.name) {
    if (state.caller.name) d.name = state.caller.name;
    else {
      set(state, "name");
      return say(`Great, ${spokenWhen(d.day, d.time, today(ctx))} is free. Can I take your name, please?`);
    }
  }
  if (!d.phone) {
    if (state.caller.phone) d.phone = state.caller.phone;
    else if (ctx.callerPhone && findPhone(ctx.callerPhone)) {
      set(state, "callerPhone");
      return say(`Thanks, ${firstName(d.name)}. ${prompt("callerPhone", state, ctx)}`);
    } else {
      set(state, "phone");
      return say(`Thanks, ${firstName(d.name)}. ${prompt("phone", state, ctx)}`);
    }
  }
  set(state, "confirm");
  return say(
    `So that's ${withArticle(svc.name)}, ${svc.minutes} minutes, at ${spokenWhen(d.day, d.time, today(ctx))}, for ${d.name}, and I'll text ${formatPhone(d.phone)}. Shall I book it?`,
  );
}

/** Put what the caller said into the booking being made. Returns the fields that changed. */
function applyFound(state: DeskState, f: Found, ctx: DeskContext, opts: { allowService: boolean }) {
  const d = state.draft;
  const changed: string[] = [];
  if (f.service && opts.allowService && f.service.id !== d.serviceId) {
    if (d.serviceId) changed.push("service");
    d.serviceId = f.service.id;
    d.serviceName = f.service.name;
  }
  if (f.day && f.day !== d.day) {
    if (d.day) changed.push("day");
    d.day = f.day;
    if (!f.time && state.awaiting === "pickAlt") d.time = undefined;
  }
  if (f.time) {
    if (f.time.kind === "exact") {
      if (d.time !== undefined && d.time !== f.time.minutes) changed.push("time");
      d.time = f.time.minutes;
      state.range = undefined;
      // A time chosen from offered times on another day takes that day.
      if (!f.day) {
        const exact = f.time.minutes;
        const offeredDay = state.offered.find((o) => o.time === exact)?.day ?? (state.offered.length && new Set(state.offered.map((o) => o.day)).size === 1 ? state.offered[0].day : undefined);
        if (offeredDay && offeredDay !== d.day) d.day = offeredDay;
      }
    } else {
      if (d.time !== undefined) changed.push("time");
      d.time = undefined;
      state.range = { from: f.time.from, to: f.time.to, label: f.time.label };
    }
  }
  if (f.name && f.name !== d.name) {
    if (d.name) changed.push("name");
    d.name = f.name;
    state.caller.name = f.name;
  }
  if (f.phone && f.phone !== d.phone) {
    if (d.phone) changed.push("phone");
    d.phone = f.phone;
    state.caller.phone = f.phone;
  }
  return changed;
}

function pickOffered(text: string, state: DeskState): Slot | null {
  const t = normalize(text);
  const o = state.offered;
  if (!o.length) return null;
  if (/\b(first|1st|earlier|earliest|earlier one|first one)\b/.test(t)) return o[0];
  if (/\b(second|2nd|middle)\b/.test(t)) return o[Math.min(1, o.length - 1)];
  if (/\b(third|3rd|last|latest|later one|last one)\b/.test(t)) return o[o.length - 1];
  return null;
}

function hasBookingDetail(f: Found) {
  return !!(f.service || f.day || f.time);
}

async function sideQuestion(text: string, state: DeskState, ctx: DeskContext): Promise<{ answer: string; events: DeskEvent[]; known: boolean }> {
  const a = await answerQuestion(text, state, ctx);
  state.lastQuestion = text;
  if (!a) return { answer: "I'm not sure about that one, I'm afraid.", events: [], known: false };
  if (!state.topics.includes(a.topic)) state.topics.push(a.topic);
  return { answer: a.text, events: [{ type: "question.answered", topic: a.topic, question: text }], known: true };
}

function startCallback(state: DeskState, ctx: DeskContext, text: string, lead: string): Out {
  state.mode = "callback";
  state.callback = { name: state.caller.name ?? state.draft.name, phone: state.caller.phone ?? state.draft.phone };
  const r = /\b(about|regarding|concerning|because)\b/i.test(text) ? reasonFrom(text) : undefined;
  if (r) state.callback.reason = r;
  return continueCallback(state, ctx, lead);
}

function continueCallback(state: DeskState, ctx: DeskContext, lead = ""): Out {
  const c = state.callback;
  const say = (s: string) => ({ reply: `${lead} ${s}`.trim(), events: [] as DeskEvent[] });
  if (!c.name) {
    set(state, "name");
    return say("Can I take your name?");
  }
  if (!c.phone) {
    if (ctx.callerPhone && findPhone(ctx.callerPhone)) {
      set(state, "callerPhone");
      return say(`Thanks, ${firstName(c.name)}. ${prompt("callerPhone", state, ctx)}`);
    }
    set(state, "phone");
    return say(`Thanks, ${firstName(c.name)}. What number should they call you on?`);
  }
  if (!c.reason) {
    set(state, "reason");
    return say("And what would you like to talk to them about?");
  }
  const open = nextOpening(ctx);
  const when = open ? `The clinic is closed right now, so they'll call you after we open at ${spokenWhen(open.day, open.time, today(ctx))}.` : "They'll call you as soon as they're free.";
  const events: DeskEvent[] = [{ type: "callback.requested", name: c.name, phone: c.phone, reason: c.reason }];
  state.caller.name = c.name;
  state.caller.phone = c.phone;
  state.mode = "idle";
  set(state, "anythingElse");
  return { reply: `${lead} Thanks, ${firstName(c.name)}. I've asked the team to call you back on ${formatPhone(c.phone)}. ${when} Is there anything else I can help with?`.trim(), events };
}

function startLookup(state: DeskState, mode: "reschedule" | "cancel", f: Found, ctx: DeskContext, lead: string): Out {
  state.mode = mode;
  state.target = undefined;
  state.draft = {};
  // Keep a new day or time said up front ("move LK-4821 to Thursday at 3").
  if (mode === "reschedule") {
    if (f.day) state.draft.day = f.day;
    if (f.time?.kind === "exact") state.draft.time = f.time.minutes;
    else if (f.time) state.range = { from: f.time.from, to: f.time.to, label: f.time.label };
  }
  if (f.ref) return withRef(state, f.ref, f, ctx, lead);
  set(state, "ref");
  return { reply: `${lead} ${mode === "cancel" ? "I can help you cancel." : "I can help you move it."} ${prompt("ref", state, ctx)}`.trim(), events: [] };
}

function withRef(state: DeskState, ref: string, f: Found, ctx: DeskContext, lead = ""): Out {
  const b = bookingFor(ref, ctx);
  if (!b) {
    const attempts = (state.target?.attempts ?? 0) + 1;
    state.target = { ref, verified: false, attempts };
    if (attempts >= 2) {
      set(state, "lookupPhone");
      return { reply: `${lead} I still can't find an upcoming booking with ${ref}. No problem, I can look it up another way. ${prompt("lookupPhone", state, ctx)}`.trim(), events: [] };
    }
    set(state, "ref");
    return { reply: `${lead} I can't find an upcoming booking with the reference ${ref}. Could you check it and read it out again?`.trim(), events: [] };
  }
  state.target = { ref: b.ref, verified: false, attempts: 0 };
  if (f.phone || f.name) return verify(state, f, ctx, lead);
  set(state, "verify");
  return { reply: `${lead || "Thanks."} ${prompt("verify", state, ctx)}`.trim(), events: [] };
}

function verify(state: DeskState, f: Found, ctx: DeskContext, lead = ""): Out {
  const b = state.target ? bookingFor(state.target.ref, ctx) : undefined;
  if (!b || !state.target) {
    set(state, "ref");
    return { reply: `${lead} ${prompt("ref", state, ctx)}`.trim(), events: [] };
  }
  const ok = (f.phone && samePhone(f.phone, b.phone)) || (!f.phone && f.name && nameMatches(f.name, b.name));
  if (!ok) {
    state.target.attempts += 1;
    if (state.target.attempts >= 2) {
      state.resume = null;
      set(state, "callbackOffer");
      return { reply: `${lead} Sorry, those details don't match the booking, so I can't change it over the phone. Would you like someone from the team to call you back to sort it out?`.trim(), events: [] };
    }
    set(state, "verify");
    return { reply: `${lead} Sorry, that doesn't match the details on that booking. Could you try the phone number on the booking?`.trim(), events: [] };
  }
  state.target.verified = true;
  state.target.attempts = 0;
  state.caller.name = state.caller.name ?? b.name;
  state.caller.phone = state.caller.phone ?? b.phone;
  const svc = ctx.services.find((s) => s.name === b.serviceName);
  const intro = `Thanks, ${firstName(b.name)}. I can see your ${b.serviceName.toLowerCase()} at ${bookingWhen(b, ctx)}.`;
  if (state.mode === "cancel") {
    set(state, "cancelConfirm");
    return { reply: `${lead} ${intro} Would you like me to cancel it?`.trim(), events: [] };
  }
  state.draft = { ...state.draft, serviceId: svc?.id, serviceName: b.serviceName, name: b.name, phone: b.phone };
  if (state.draft.day || state.range) return advance(state, ctx, `${lead} ${intro}`.trim());
  set(state, "date");
  return { reply: `${lead} ${intro} What day would you like to move it to?`.trim(), events: [] };
}

function miss(state: DeskState, ctx: DeskContext): Out {
  state.misses += 1;
  if (state.misses >= 2) {
    state.resume = state.awaiting;
    state.misses = 0;
    set(state, "callbackOffer");
    return { reply: "I'm sorry, I'm having trouble understanding. Would you like someone from the team to call you back?", events: [] };
  }
  if (state.mode === "idle" && (state.awaiting === null || state.awaiting === "anythingElse")) {
    return { reply: "Sorry, I didn't quite catch that. I can book, move or cancel an appointment, answer questions about the clinic, or take a message. What would you like to do?", events: [] };
  }
  return { reply: `Sorry, I didn't quite catch that. ${prompt(state.awaiting, state, ctx, true)}`, events: [] };
}

function finish(state: DeskState, reply: string, events: DeskEvent[], intent: Intent | string): StepResult {
  return { reply: reply.replace(/\s+/g, " ").trim(), state, events, intent };
}

/** What the desk says when a call starts. */
export function greetingFor(ctx: DeskContext, custom?: string | null) {
  if (custom) return custom;
  const h = toLocal(ctx.now, ctx.tz).minutes / 60;
  const part = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  return `${part}, thanks for calling ${ctx.businessName}. I'm the virtual front desk. How can I help you today?`;
}

/**
 * One turn of the conversation: what the caller said in, the desk's reply,
 * the new state and anything that happened (a booking made, a message taken).
 */
export async function step(prev: DeskState, utterance: string, ctx: DeskContext): Promise<StepResult> {
  const state: DeskState = structuredClone(prev);
  const text = utterance.trim().slice(0, 500);
  if (state.ended) return finish(state, "This call has ended.", [], "ended");
  if (!text) {
    const m = miss(state, ctx);
    return finish(state, m.reply.replace("Sorry, I didn't quite catch that.", "Sorry, I didn't hear anything."), [], "silence");
  }

  const intent = detectIntent(text);
  const f = extract(text, state, ctx);
  const yn = yesNo(text);
  const inFlow = state.mode !== "idle";
  const bookingLike = state.mode === "booking" || (state.mode === "reschedule" && state.target?.verified);
  const out = (o: Out, i: Intent | string = intent) => finish(state, o.reply, o.events, i);

  // Goodbye ends the call wherever we are (unless it's the answer to a yes/no question).
  if ((intent === "goodbye" || /\b(bye|goodbye|hang up)\b/.test(normalize(text))) && !(state.awaiting === "confirm" && yn === "no") && !hasBookingDetail(f)) {
    const unfinished = (state.mode === "booking" && state.draft.serviceId) || state.mode === "reschedule" || state.mode === "cancel";
    state.ended = true;
    state.mode = "idle";
    set(state, null);
    return finish(state, `${unfinished ? "No problem, I haven't changed anything. " : ""}${ending(ctx)}`, [{ type: "call.ended" }], "goodbye");
  }

  if (inFlow && isAbort(text) && !hasBookingDetail(f)) {
    state.mode = "idle";
    state.draft = {};
    state.target = undefined;
    state.offered = [];
    state.range = undefined;
    set(state, "anythingElse");
    return out({ reply: "No problem, I've left everything as it was. Is there anything else I can help with?", events: [] }, "abort");
  }

  // Questions get answered wherever we are; then we carry on where we were.
  const slotAnswer =
    (bookingLike && hasBookingDetail(f) && !asksForDetail(text)) ||
    (state.awaiting === "name" && !!f.name) ||
    ((state.awaiting === "phone" || state.awaiting === "lookupPhone" || state.awaiting === "verify") && !!f.phone) ||
    (state.awaiting === "ref" && !!f.ref);
  if (intent === "question" && !slotAnswer) {
    const q = await sideQuestion(text, state, ctx);
    if (!q.known) {
      state.resume = state.awaiting;
      set(state, "callbackOffer");
      return out({ reply: `${q.answer} Would you like me to take a message so someone from the team can call you back?`, events: [] });
    }
    state.misses = 0;
    // An answer about opening hours that names an open day also sets the day of a booking.
    if (bookingLike && f.day && !state.draft.day && ctx.hours[weekdayOf(f.day)] && /\b(open|hours)\b/.test(normalize(text))) {
      state.draft.day = f.day;
      const o = advance(state, ctx, q.answer);
      return out({ reply: o.reply, events: q.events });
    }
    if (inFlow && state.awaiting) {
      const back = state.awaiting === "pickAlt" || state.awaiting === "time" ? prompt(state.awaiting, state, ctx) : prompt(state.awaiting, state, ctx);
      return out({ reply: `${q.answer} Now, ${back.charAt(0).toLowerCase()}${back.slice(1)}`, events: q.events });
    }
    const svc = findService(text, ctx.services);
    if (svc && PRICE.test(normalize(text))) {
      state.draft = { serviceId: svc.id, serviceName: svc.name };
      set(state, "offerBook");
      return out({ reply: `${q.answer} Would you like me to book one for you?`, events: q.events });
    }
    set(state, "anythingElse");
    return out({ reply: `${q.answer} Is there anything else I can help with?`, events: q.events });
  }

  switch (state.awaiting) {
    case "confirm": {
      if (state.mode === "booking" || state.mode === "reschedule") {
        const changed = applyFound(state, f, ctx, { allowService: state.mode === "booking" });
        if (changed.length || (hasBookingDetail(f) && yn !== "yes")) {
          state.misses = 0;
          return out(advance(state, ctx, "No problem."), "change");
        }
        if (yn === "yes") return out(state.mode === "booking" ? book(state, ctx) : moveBooking(state, ctx), "yes");
        if (yn === "no") {
          set(state, "change");
          return out({ reply: "No problem. What would you like to change?", events: [] }, "no");
        }
        return out(miss(state, ctx));
      }
      break;
    }
    case "change": {
      const changed = applyFound(state, f, ctx, { allowService: state.mode === "booking" });
      const t = normalize(text);
      if (changed.length || hasBookingDetail(f) || f.name || f.phone) return out(advance(state, ctx, "Okay."), "change");
      if (/\b(time)\b/.test(t)) {
        state.draft.time = undefined;
        return out(advance(state, ctx, "Sure."), "change");
      }
      if (/\b(day|date)\b/.test(t)) {
        state.draft.day = undefined;
        state.draft.time = undefined;
        return out(advance(state, ctx, "Sure."), "change");
      }
      if (/\b(service|treatment|appointment type|type)\b/.test(t) && state.mode === "booking") {
        state.draft.serviceId = undefined;
        return out(advance(state, ctx, "Sure."), "change");
      }
      if (/\b(name)\b/.test(t)) {
        state.draft.name = undefined;
        state.caller.name = undefined;
        return out(advance(state, ctx, "Sure."), "change");
      }
      if (/\b(number|phone)\b/.test(t)) {
        state.draft.phone = undefined;
        state.caller.phone = undefined;
        set(state, "phone");
        return out({ reply: `Sure. ${prompt("phone", state, ctx)}`, events: [] }, "change");
      }
      if (yn === "no" || /\b(nothing|it's fine|it is fine|all good|looks good)\b/.test(t)) return out(advance(state, ctx, "Okay."), "no");
      return out(miss(state, ctx));
    }
    case "pickAlt":
    case "time":
    case "date":
    case "service":
    case "name":
    case "phone": {
      if (state.mode === "callback") break;
      if (!bookingLike) break;
      if (state.awaiting === "service" && !f.service) {
        const t = normalize(text);
        const i = /\b(first|1st)\b/.test(t) ? 0 : /\b(second|2nd)\b/.test(t) ? 1 : /\b(third|3rd)\b/.test(t) ? 2 : /\b(fourth|4th)\b/.test(t) ? 3 : /\b(fifth|5th|last)\b/.test(t) ? ctx.services.length - 1 : -1;
        const svc = ctx.services[i];
        if (svc && state.mode === "booking") {
          state.draft.serviceId = svc.id;
          state.draft.serviceName = svc.name;
          state.misses = 0;
          return out(advance(state, ctx, `${withArticle(svc.name).replace(/^./, (c) => c.toUpperCase())}, great.`), "pick");
        }
      }
      if (state.awaiting === "pickAlt" || state.awaiting === "time") {
        const picked = pickOffered(text, state);
        if (picked) {
          state.draft.day = picked.day;
          state.draft.time = picked.time;
          state.misses = 0;
          return out(advance(state, ctx), "pick");
        }
        const t = normalize(text);
        if (state.awaiting === "pickAlt" && /\b(later|anything later|something later)\b/.test(t) && state.offered.length) {
          const last = state.offered[state.offered.length - 1];
          state.draft.day = last.day;
          state.range = { from: last.time + 30, to: 24 * 60, label: `after ${last.time + 30}` };
          return out(advance(state, ctx), "later");
        }
        if (state.awaiting === "pickAlt" && /\b(earlier|anything earlier|something earlier)\b/.test(t) && state.offered.length) {
          const first = state.offered[0];
          state.draft.day = first.day;
          state.range = { from: 0, to: first.time, label: `before ${first.time}` };
          return out(advance(state, ctx), "earlier");
        }
        if (!hasBookingDetail(f) && yn === "yes" && state.offered.length) {
          state.draft.day = state.offered[0].day;
          state.draft.time = state.offered[0].time;
          return out(advance(state, ctx), "yes");
        }
        if (!hasBookingDetail(f) && yn === "no") {
          state.draft.time = undefined;
          state.offered = [];
          set(state, "time");
          return out({ reply: "No problem. What other day or time would suit you?", events: [] }, "no");
        }
      }
      const before = JSON.stringify(state.draft);
      const changed = applyFound(state, f, ctx, { allowService: state.mode === "booking" });
      if (state.awaiting === "phone" && !f.phone && /\d/.test(text)) {
        return out({ reply: "Sorry, I didn't get the whole number. Could you say it again, digit by digit?", events: [] });
      }
      if (JSON.stringify(state.draft) !== before || state.range) {
        state.misses = 0;
        return out(advance(state, ctx, changed.length ? "No problem." : ""), intent === "unknown" ? "details" : intent);
      }
      if (intent === "book" || intent === "yes") return out(advance(state, ctx), intent);
      if (intent === "cancel" || intent === "reschedule" || intent === "human") break;
      return out(miss(state, ctx));
    }
    case "callerPhone": {
      const target = state.mode === "callback" ? state.callback : state.draft;
      if (f.phone) target.phone = f.phone;
      else if (yn === "yes") target.phone = findPhone(ctx.callerPhone ?? "") ?? undefined;
      else if (yn === "no") {
        set(state, "phone");
        return out({ reply: `Okay. ${state.mode === "callback" ? "What number should they call you on?" : prompt("phone", state, ctx)}`, events: [] });
      } else return out(miss(state, ctx));
      if (target.phone) state.caller.phone = target.phone;
      return out(state.mode === "callback" ? continueCallback(state, ctx) : advance(state, ctx));
    }
    case "ref": {
      if (f.ref) return out(withRef(state, f.ref, f, ctx), "ref");
      if (dontKnow(text)) {
        set(state, "lookupPhone");
        return out({ reply: `No problem. ${prompt("lookupPhone", state, ctx)}`, events: [] });
      }
      if (f.phone) {
        set(state, "lookupPhone");
        return out(lookupByPhone(state, f.phone, ctx), "phone");
      }
      if (intent === "book" || intent === "human" || intent === "cancel" || intent === "reschedule") break;
      return out(miss(state, ctx));
    }
    case "verify": {
      if (f.phone || f.name) return out(verify(state, f, ctx), "verify");
      if (dontKnow(text)) {
        state.resume = null;
        set(state, "callbackOffer");
        return out({ reply: "No problem. I can ask the team to call you back and sort it out. Would you like that?", events: [] });
      }
      return out(miss(state, ctx));
    }
    case "lookupPhone": {
      if (f.phone) return out(lookupByPhone(state, f.phone, ctx), "phone");
      return out(miss(state, ctx));
    }
    case "lookupName": {
      if (f.name && state.target) {
        const b = bookingFor(state.target.ref, ctx);
        if (b && nameMatches(f.name, b.name)) return out(verify(state, { ...f, phone: b.phone }, ctx), "verify");
        return out(verify(state, { ...f, phone: "0000000" }, ctx), "verify");
      }
      return out(miss(state, ctx));
    }
    case "cancelConfirm": {
      if (yn === "yes" || intent === "cancel") return out(cancelBooking(state, ctx), "yes");
      if (yn === "no") {
        state.mode = "idle";
        state.target = undefined;
        set(state, "anythingElse");
        return out({ reply: "Okay, I'll keep your booking as it is. Is there anything else I can help with?", events: [] }, "no");
      }
      return out(miss(state, ctx));
    }
    case "reason": {
      if (state.mode === "callback") {
        state.callback.reason = reasonFrom(text);
        return out(continueCallback(state, ctx), "reason");
      }
      break;
    }
    case "callbackOffer": {
      if (yn === "yes" || intent === "human") {
        state.misses = 0;
        return out(startCallback(state, ctx, "", "Of course."), "human");
      }
      if (yn === "no") {
        state.misses = 0;
        const resume = state.resume;
        state.resume = undefined;
        if (resume && state.mode !== "idle" && resume !== "callbackOffer") {
          set(state, resume);
          return out({ reply: `Okay, let's try again. ${prompt(resume, state, ctx)}`, events: [] }, "no");
        }
        state.mode = "idle";
        set(state, "anythingElse");
        return out({ reply: "Okay. Is there anything else I can help with?", events: [] }, "no");
      }
      break;
    }
    case "offerBook": {
      if (yn === "yes" && !hasBookingDetail(f)) {
        state.mode = "booking";
        state.range = undefined;
        return out(advance(state, ctx, "Great."), "book");
      }
      if (yn === "no" && !hasBookingDetail(f)) {
        state.draft = {};
        set(state, "anythingElse");
        return out({ reply: "No problem. Is there anything else I can help with?", events: [] }, "no");
      }
      if (hasBookingDetail(f) && intent !== "cancel" && intent !== "reschedule") {
        state.mode = "booking";
        applyFound(state, f, ctx, { allowService: true });
        return out(advance(state, ctx), "book");
      }
      state.draft = {};
      break;
    }
    case "anythingElse": {
      if (yn === "no" && intent !== "book") {
        state.ended = true;
        set(state, null);
        return finish(state, ending(ctx), [{ type: "call.ended" }], "goodbye");
      }
      if (yn === "yes" && intent === "yes" && !hasBookingDetail(f)) {
        set(state, null);
        return out({ reply: "Sure, what can I help with?", events: [] });
      }
      break;
    }
  }

  // A callback being taken: name, phone.
  if (state.mode === "callback" && (state.awaiting === "name" || state.awaiting === "phone")) {
    if (state.awaiting === "name" && f.name) state.callback.name = f.name;
    else if (state.awaiting === "phone" && f.phone) state.callback.phone = f.phone;
    else if (f.phone) state.callback.phone = f.phone;
    else return out(miss(state, ctx));
    state.misses = 0;
    return out(continueCallback(state, ctx));
  }

  // Something new.
  if (intent !== "unknown" || hasBookingDetail(f) || f.name) state.misses = 0;
  switch (intent) {
    case "cancel":
      return out(startLookup(state, "cancel", f, ctx, inFlow && state.mode === "booking" ? "Okay." : "Sure."));
    case "reschedule":
      return out(startLookup(state, "reschedule", f, ctx, "Sure."));
    case "human": {
      const open = nextOpening(ctx);
      return out(startCallback(state, ctx, text, open ? "Of course. The clinic is closed right now, so I'll take a message for the team." : "Of course. The team is with patients right now, so I'll take a message and have someone call you back."));
    }
    case "book":
    default: {
      if (intent === "book" || hasBookingDetail(f)) {
        state.mode = "booking";
        state.draft = { name: state.caller.name, phone: state.caller.phone };
        state.target = undefined;
        state.offered = [];
        state.range = undefined;
        applyFound(state, f, ctx, { allowService: true });
        const lead = f.service || f.day || f.time ? "" : "Sure, I can help you book.";
        return out(advance(state, ctx, lead), "book");
      }
      if (intent === "greeting") {
        set(state, null);
        return out({ reply: f.name ? `Hi ${firstName(f.name)}! How can I help you today?` : "Hi there! How can I help you today?", events: [] });
      }
      if (intent === "thanks") {
        set(state, "anythingElse");
        return out({ reply: "You're very welcome! Is there anything else I can help with?", events: [] });
      }
      if (intent === "smalltalk") {
        const t = normalize(text);
        const reply = /\bhow are you|how's it going|how is it going|how's your day|how is your day\b/.test(t)
          ? "I'm doing well, thanks for asking! How can I help you today?"
          : /\bjoke\b/.test(t)
            ? "Why did the physio bring a ladder? To help with your step-ups! Now, how can I help you today?"
            : `I'm the virtual front desk for ${ctx.businessName}. I can book, move or cancel appointments, answer questions, or take a message for the team. How can I help?`;
        set(state, null);
        return out({ reply, events: [] });
      }
      if (intent === "yes") {
        set(state, null);
        return out({ reply: "Great. How can I help you today?", events: [] });
      }
      if (intent === "no") {
        set(state, "anythingElse");
        return out({ reply: "Okay. Is there anything else I can help with?", events: [] });
      }
      if (f.name && !inFlow) {
        state.caller.name = f.name;
        set(state, null);
        return out({ reply: `Nice to meet you, ${firstName(f.name)}. How can I help you today?`, events: [] }, "name");
      }
      return out(miss(state, ctx), "unknown");
    }
  }
}

function lookupByPhone(state: DeskState, phone: string, ctx: DeskContext): Out {
  const matches = upcoming(ctx)
    .filter((b) => samePhone(b.phone, phone))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  if (!matches.length) {
    state.resume = null;
    set(state, "callbackOffer");
    return { reply: "Sorry, I can't find an upcoming booking for that number. Would you like someone from the team to call you back?", events: [] };
  }
  state.target = { ref: matches[0].ref, verified: false, attempts: 0, lookupPhone: phone };
  set(state, "lookupName");
  return { reply: `Thanks. I've found ${matches.length > 1 ? "a few bookings" : "a booking"} for that number. ${prompt("lookupName", state, ctx)}`, events: [] };
}

function book(state: DeskState, ctx: DeskContext): Out {
  const d = state.draft;
  const svc = service(ctx, d.serviceId);
  if (!svc || !d.day || d.time === undefined || !d.name || !d.phone) return advance(state, ctx);
  if (slotProblem(d.day, d.time, svc.minutes, ctx)) return advance(state, ctx, "Oh, I'm sorry, that time has just been taken.");
  const start = zonedToUtc(d.day, d.time, ctx.tz);
  const end = new Date(start.getTime() + svc.minutes * 60_000);
  const ref = makeRef(ctx);
  const when = spokenWhen(d.day, d.time, today(ctx));
  state.mode = "idle";
  state.caller = { name: d.name, phone: d.phone };
  state.draft = { ...d };
  state.offered = [];
  set(state, "anythingElse");
  return {
    reply: `You're all booked for ${when}. Your reference is ${ref}. I'll text a confirmation to ${formatPhone(d.phone)}. Is there anything else I can help with?`,
    events: [{ type: "booking.created", ref, serviceId: svc.id, serviceName: svc.name, start, end, name: d.name, phone: d.phone }],
  };
}

function moveBooking(state: DeskState, ctx: DeskContext): Out {
  const d = state.draft;
  const b = state.target ? bookingFor(state.target.ref, ctx) : undefined;
  const svc = service(ctx, d.serviceId) ?? ctx.services.find((s) => s.name === b?.serviceName);
  if (!b || !svc || !d.day || d.time === undefined) return advance(state, ctx);
  if (slotProblem(d.day, d.time, svc.minutes, ctx, b.ref)) return advance(state, ctx, "Oh, I'm sorry, that time has just been taken.");
  const start = zonedToUtc(d.day, d.time, ctx.tz);
  const end = new Date(start.getTime() + svc.minutes * 60_000);
  state.mode = "idle";
  state.target = undefined;
  set(state, "anythingElse");
  return {
    reply: `All done. Your ${svc.name.toLowerCase()} is now at ${spokenWhen(d.day, d.time, today(ctx))}, and your reference stays ${b.ref}. I'll text you the new time. Is there anything else I can help with?`,
    events: [{ type: "booking.rescheduled", ref: b.ref, serviceName: b.serviceName, start, end, name: b.name, phone: b.phone, previousStart: b.start }],
  };
}

function cancelBooking(state: DeskState, ctx: DeskContext): Out {
  const b = state.target ? bookingFor(state.target.ref, ctx) : undefined;
  if (!b) {
    state.mode = "idle";
    set(state, "anythingElse");
    return { reply: "Sorry, I couldn't find that booking any more. Is there anything else I can help with?", events: [] };
  }
  const late = b.start.getTime() - ctx.now.getTime() < 24 * 3_600_000;
  const svc = ctx.services.find((s) => s.name === b.serviceName);
  state.mode = "idle";
  state.target = undefined;
  state.draft = svc ? { serviceId: svc.id, serviceName: svc.name, name: b.name, phone: b.phone } : {};
  set(state, svc ? "offerBook" : "anythingElse");
  return {
    reply: `Done. Your ${b.serviceName.toLowerCase()} at ${bookingWhen(b, ctx)} is cancelled.${late ? " As it was less than 24 hours away, a late cancellation fee of half the session price may apply." : ""} ${svc ? "Would you like to book another time instead?" : "Is there anything else I can help with?"}`,
    events: [{ type: "booking.cancelled", ref: b.ref, serviceName: b.serviceName, start: b.start, name: b.name, phone: b.phone }],
  };
}

/** Apply a turn's events to a list of bookings (used by tests, the demo data and the call store). */
export function applyEvents(bookings: ExistingBooking[], events: DeskEvent[]) {
  for (const e of events) {
    if (e.type === "booking.created") bookings.push({ ref: e.ref, serviceName: e.serviceName, start: e.start, end: e.end, name: e.name, phone: e.phone, status: "Confirmed" });
    if (e.type === "booking.rescheduled") {
      const b = bookings.find((x) => x.ref === e.ref);
      if (b) {
        b.start = e.start;
        b.end = e.end;
      }
    }
    if (e.type === "booking.cancelled") {
      const b = bookings.find((x) => x.ref === e.ref);
      if (b) b.status = "Cancelled";
    }
  }
  return bookings;
}
