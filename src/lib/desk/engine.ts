// The front desk's conversation: one call to `step` per thing the caller says.
// It works out what they want, asks for one missing detail at a time, checks
// the calendar, and books, moves or cancels bookings. What it asks for, and
// how the calendar fills up, come from the business's profile (a clinic, a
// salon, a restaurant, a home repair service, an office…). It never needs an
// AI service, so every decision is predictable and tested.
import { asksForDetail, detectIntent, dontKnow, isAbort, type Intent, yesNo } from "./intent";
import {
  addressIn,
  choiceIn,
  findName,
  findPhone,
  findRef,
  findService,
  firstName,
  formatPhone,
  isUrgent,
  loosePartyIn,
  normalize,
  parseDate,
  parseTime,
  partyIn,
  samePhone,
  stripRef,
  type TimeAsk,
} from "./parse";
import { ANY_WORDS, rulesFor } from "./profiles";
import { addDays, daysBetween, spokenDay, spokenTime, spokenWhen, toLocal, weekdayOf, WEEKDAYS, zonedToUtc } from "./time";
import type { Awaiting, ChoiceSlot, DeskContext, DeskEvent, DeskState, ExistingBooking, Rules, ServiceInfo, Slot, StepResult } from "./types";

export { initialState } from "./types";

const MAX_DAYS_AHEAD = 60;

/** The business's booking rules (the physio clinic's when none are given). */
export function rulesOf(ctx: Pick<DeskContext, "rules">): Rules {
  return ctx.rules ?? rulesFor("clinic");
}

// ---------------------------------------------------------------- calendar

/** What a booking needs from the calendar besides a time: guests, a named stylist, an emergency slot. */
export type Need = { party?: number; staff?: string; urgent?: boolean };

function widestHours(ctx: DeskContext): [number, number] {
  const open = ctx.hours.filter(Boolean) as { open: number; close: number }[];
  if (!open.length) return [8 * 60, 19 * 60];
  return [Math.min(...open.map((h) => h.open)), Math.max(...open.map((h) => h.close))];
}

function staffSlot(rules: Rules): ChoiceSlot | undefined {
  const s = rules.scheduling;
  return s.type === "staff" ? rules.choices.find((c) => c.key === s.slot) : undefined;
}

/**
 * Whether the calendar is full at this time for this booking, by the
 * business's rules: one booking at a time, a free stylist, enough free seats,
 * or room in an arrival window.
 */
export function capacityFull(start: Date, end: Date, need: Need, bookings: ExistingBooking[], rules: Rules, ignoreRef?: string) {
  const live = bookings.filter((b) => b.status === "Confirmed" && b.ref !== ignoreRef && start < b.end && end > b.start);
  const s = rules.scheduling;
  if (s.type === "covers") return live.reduce((n, b) => n + (b.partySize ?? 2), 0) + (need.party ?? 2) > s.maxCovers;
  if (s.type === "windows") return live.length >= s.perWindow + (need.urgent ? 1 : 0);
  if (s.type === "staff") {
    const names = staffSlot(rules)?.options.map((o) => o.value) ?? [];
    const busy = (n: string) => live.some((b) => b.details?.[s.slot] === n);
    if (need.staff && names.includes(need.staff)) return busy(need.staff);
    const unassigned = live.filter((b) => !names.includes(b.details?.[s.slot] ?? "")).length;
    return names.filter((n) => !busy(n)).length - unassigned <= 0;
  }
  return live.length > 0;
}

/** The stylist (or other staff member) who takes a booking: the one asked for, or the first free. */
export function assignStaff(start: Date, end: Date, need: Need, bookings: ExistingBooking[], rules: Rules, ignoreRef?: string) {
  const slot = staffSlot(rules);
  if (!slot) return undefined;
  if (need.staff && slot.options.some((o) => o.value === need.staff)) return need.staff;
  const live = bookings.filter((b) => b.status === "Confirmed" && b.ref !== ignoreRef && start < b.end && end > b.start);
  return slot.options.map((o) => o.value).find((n) => !live.some((b) => b.details?.[slot.key] === n));
}

export type SlotProblem = "closed" | "beforeOpen" | "afterClose" | "past" | "notice" | "taken" | "tooFar";

export function slotProblem(day: string, time: number, minutes: number, ctx: DeskContext, ignoreRef?: string, need: Need = {}): SlotProblem | null {
  const hours = ctx.hours[weekdayOf(day)];
  if (!hours) return "closed";
  if (time < hours.open) return "beforeOpen";
  if (time + minutes > hours.close) return "afterClose";
  const start = zonedToUtc(day, time, ctx.tz);
  const end = new Date(start.getTime() + minutes * 60_000);
  if (start.getTime() <= ctx.now.getTime()) return "past";
  const notice = need.urgent ? 0 : (ctx.minNoticeMinutes ?? 60);
  if (start.getTime() - ctx.now.getTime() < notice * 60_000) return "notice";
  if (daysBetween(toLocal(ctx.now, ctx.tz).day, day) > MAX_DAYS_AHEAD) return "tooFar";
  return capacityFull(start, end, need, ctx.bookings, rulesOf(ctx), ignoreRef) ? "taken" : null;
}

/** The start times a day offers: every few minutes, or the start of each arrival window. */
function candidates(day: string, minutes: number, ctx: DeskContext) {
  const hours = ctx.hours[weekdayOf(day)];
  if (!hours) return [];
  const r = rulesOf(ctx);
  if (r.scheduling.type === "windows") return r.scheduling.windows.filter((w) => w.from >= hours.open && w.to <= hours.close).map((w) => w.from);
  const out: number[] = [];
  for (let t = Math.ceil(hours.open / r.step) * r.step; t + minutes <= hours.close; t += r.step) out.push(t);
  return out;
}

/** Free start times on a day between `from` and `to` (minutes). */
export function freeTimes(day: string, minutes: number, ctx: DeskContext, from = 0, to = 24 * 60, ignoreRef?: string, need: Need = {}) {
  const windows = rulesOf(ctx).scheduling.type === "windows";
  return candidates(day, minutes, ctx).filter((t) => (windows ? t < to && t + minutes > from : t >= from && t < to) && !slotProblem(day, t, minutes, ctx, ignoreRef, need));
}

/** The nearest free times to the one asked for: the same day first, then the next open days. */
export function alternatives(day: string, desired: number, minutes: number, ctx: DeskContext, ignoreRef?: string, count = 3, need: Need = {}): Slot[] {
  const same = freeTimes(day, minutes, ctx, 0, 24 * 60, ignoreRef, need);
  if (same.length) {
    const picks = same
      .map((t) => ({ t, d: Math.abs(t - desired) + (t < desired ? 1 : 0) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, count)
      .map((x) => ({ day, time: x.t }))
      .sort((a, b) => a.time - b.time);
    // Only one time left that day: add the nearest times on the next open day too.
    if (picks.length === 1 && count > 1) return [...picks, ...alternatives(firstOpenDay(addDays(day, 1), ctx), desired, minutes, ctx, ignoreRef, count - 1, need).filter((s) => s.day !== day)];
    return picks;
  }
  for (let i = 1; i <= 14; i++) {
    const next = addDays(day, i);
    const times = freeTimes(next, minutes, ctx, 0, 24 * 60, ignoreRef, need);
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
function suggestions(day: string, minutes: number, ctx: DeskContext, from = 0, to = 24 * 60, ignoreRef?: string, need: Need = {}): Slot[] {
  const times = freeTimes(day, minutes, ctx, from, to, ignoreRef, need);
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

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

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

function windowAt(time: number, ctx: Pick<DeskContext, "rules">) {
  const s = rulesOf(ctx).scheduling;
  return s.type === "windows" ? s.windows.find((w) => w.from === time) : undefined;
}

/** A start time as said: "4:30 PM", or an arrival window "8 AM to 12 PM". */
export function slotLabel(time: number, ctx: Pick<DeskContext, "rules">) {
  const w = windowAt(time, ctx);
  return w ? `${spokenTime(w.from)} to ${spokenTime(w.to)}` : spokenTime(time);
}

/** "5 PM tomorrow, Thursday, December 24", or "the 8 AM to 12 PM window on Monday, December 28". */
export function whenPhrase(day: string, time: number, ctx: DeskContext) {
  return windowAt(time, ctx) ? `the ${slotLabel(time, ctx)} window ${onDay(day, ctx)}` : spokenWhen(day, time, today(ctx));
}

/** "at 5 PM on Monday…" or "in the 8 AM to 12 PM window on Monday…". */
function atWhen(day: string, time: number, ctx: DeskContext) {
  return `${windowAt(time, ctx) ? "in" : "at"} ${whenPhrase(day, time, ctx)}`;
}

/** "4 PM, 4:30 PM or 6 PM on Monday, December 29". */
export function offerText(slots: Slot[], ctx: DeskContext) {
  const days = [...new Set(slots.map((s) => s.day))];
  return days.map((d) => `${list(slots.filter((s) => s.day === d).map((s) => slotLabel(s.time, ctx)))} ${onDay(d, ctx)}`).join(", or ");
}

function withArticle(name: string) {
  const n = name.toLowerCase();
  if (/needling$/.test(n) || (/s$/.test(n) && !/ss$/.test(n))) return n;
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

/** When the business next opens, or null if it is open now. */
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
  return whenPhrase(l.day, l.minutes, ctx);
}

function bookingAt(b: ExistingBooking, ctx: DeskContext) {
  const l = toLocal(b.start, ctx.tz);
  return atWhen(l.day, l.minutes, ctx);
}

/** "sports massage", "table for 4", "plumbing visit". */
export function bookingLabel(b: { serviceName: string; partySize?: number | null }) {
  return b.partySize ? `table for ${b.partySize}` : b.serviceName.toLowerCase();
}

/** Clean up what the caller said a call-back is about. */
function reasonFrom(text: string) {
  const m = /\b(?:about|regarding|re|concerning|because)\s+(.+)/i.exec(text);
  const r = (m ? m[1] : text).trim().replace(/[.?!]+$/, "");
  return r.length > 160 ? `${r.slice(0, 157)}...` : r;
}

type Found = {
  service: ServiceInfo | null;
  day: string | null;
  time: TimeAsk | null;
  name: string | null;
  phone: string | null;
  ref: string | null;
  party: number | null;
  address: string | null;
  choices: Record<string, string>;
  urgent: boolean;
};

function extract(text: string, state: DeskState, ctx: DeskContext): Found {
  const r = rulesOf(ctx);
  const prefix = ctx.refPrefix ?? "LK";
  const awaiting = state.awaiting;
  const ref = findRef(text, prefix, awaiting === "ref");
  const phone = findPhone(stripRef(text, prefix));
  const bare = awaiting === "time" || awaiting === "pickAlt" || awaiting === "change";
  const window = widestHours(ctx);

  // Take out a party size and an address first, so their numbers aren't read as times or dates.
  let rest = text;
  let party: number | null = null;
  if (r.party && !phone) {
    const p = partyIn(text, awaiting === "party");
    if (p) {
      party = p.n;
      rest = p.rest;
    } else {
      const loose = loosePartyIn(text);
      if (loose && parseTime(loose.rest, { window })) {
        party = loose.n;
        rest = loose.rest;
      }
    }
  }
  let address: string | null = null;
  if (r.address && awaiting !== "phone" && awaiting !== "lookupPhone" && awaiting !== "verify" && awaiting !== "callerPhone") {
    const a = addressIn(rest, awaiting === "address");
    if (a) {
      address = a.address;
      rest = a.rest;
    }
  }
  const choices: Record<string, string> = {};
  for (const c of r.choices) {
    const v = choiceIn(text, c, awaiting === "choice" && state.choiceKey === c.key, ANY_WORDS);
    if (v) choices[c.key] = v;
  }

  const noTime = awaiting === "ref" || awaiting === "phone" || awaiting === "lookupPhone" || awaiting === "verify" || awaiting === "address";
  let time = noTime ? null : parseTime(rest, { bare, window });
  // Home visits: a clock time means the arrival window it falls in.
  if (time?.kind === "exact" && r.scheduling.type === "windows") {
    const t = time.minutes;
    const w = r.scheduling.windows.find((x) => t >= x.from && t < x.to);
    if (w) time = { kind: "exact", minutes: w.from };
  }
  return {
    service: findService(text, ctx.services),
    day: parseDate(rest, today(ctx)),
    time,
    name: findName(text, awaiting === "name" || awaiting === "lookupName" || (awaiting === "verify" && !phone)),
    phone,
    ref,
    party,
    address,
    choices,
    urgent: !!r.urgent && isUrgent(text, r.urgent.keywords),
  };
}

// ---------------------------------------------------------------- questions

const PRICE = /\b(price|prices|pricing|cost|costs|how much|fee|fees|charge|rate|rates)\b/;
const HOURS = /\b(hours|open|opening|close|closing|closed|do you work|are you working)\b/;
const SERVICES = /\b(what (services|treatments|kind of|types? of)|what do you (offer|do|treat|have)|which services|services do you|treatments do you|list of services)\b/;

function priceOf(s: ServiceInfo) {
  return s.price > 0 ? `$${s.price}` : "free";
}

async function answerQuestion(text: string, state: DeskState, ctx: DeskContext): Promise<{ text: string; topic: string } | null> {
  const t = normalize(text);
  const r = rulesOf(ctx);
  const svc = findService(text, ctx.services);
  if (PRICE.test(t) && !r.pricesFromPages && !/\b(cancel|cancellation|late|no show|missed|parking)\b/.test(t)) {
    if (svc) return { text: svc.price > 0 ? `${cap(withArticle(svc.name))} is ${svc.minutes} minutes and costs $${svc.price}.` : `${cap(withArticle(svc.name))} is ${svc.minutes} minutes and is free of charge.`, topic: "Prices" };
    if (!/\b(insurance|parking)\b/.test(t)) return { text: `${list(ctx.services.map((s, i) => `${i === 0 ? cap(withArticle(s.name)) : withArticle(s.name)} is ${priceOf(s)}`), "and")}.`, topic: "Prices" };
  }
  // Holidays are only in the business's own pages.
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
        text: h ? `${open}, we're open ${spokenTime(h.open)} to ${spokenTime(h.close)}.` : `Sorry, we're closed ${label === "today" ? "today" : `on ${WEEKDAYS[weekdayOf(day)]}s`}. ${hoursText(ctx)}`,
        topic: "Opening hours",
      };
    }
    return { text: hoursText(ctx), topic: "Opening hours" };
  }
  if (SERVICES.test(t) && !r.party) {
    return { text: `We offer ${list(ctx.services.map((s) => withArticle(s.name)))}.`, topic: "Services" };
  }
  return ctx.answer(text, state.lastQuestion ?? "");
}

// ---------------------------------------------------------------- the conversation

type Out = { reply: string; events: DeskEvent[] };

function serviceList(ctx: DeskContext) {
  return list(ctx.services.map((s) => withArticle(s.name)));
}

function choiceSlot(state: DeskState, ctx: DeskContext) {
  return rulesOf(ctx).choices.find((c) => c.key === state.choiceKey);
}

function prompt(awaiting: Awaiting, state: DeskState, ctx: DeskContext, again = false): string {
  const d = state.draft;
  const r = rulesOf(ctx);
  const w = r.words;
  switch (awaiting) {
    case "service":
      return (again ? w.serviceAgain : w.serviceAsk).replace("{list}", serviceList(ctx));
    case "party":
      return again ? (r.party?.again ?? "How many people?") : (r.party?.prompt ?? "How many people?");
    case "address":
      return again ? (r.address?.again ?? "What's the address?") : (r.address?.prompt ?? "What's the address?");
    case "choice": {
      const c = choiceSlot(state, ctx);
      return c ? (again ? c.again : c.prompt) : "";
    }
    case "date":
      return again ? "Which day would you like? For example, tomorrow or next Monday." : "What day would suit you?";
    case "time":
      return d.day ? `${w.timeAsk} ${onDay(d.day, ctx)}?` : `${w.timeAsk}?`;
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
    case "ref": {
      const letters = (ctx.refPrefix ?? "LK").split("").join(" ");
      return again ? `What's the booking reference? It's ${letters} followed by four digits.` : `What's your booking reference? It starts with ${letters}.`;
    }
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

function needOf(state: DeskState, ctx: DeskContext): Need {
  const d = state.draft;
  const slot = staffSlot(rulesOf(ctx));
  const staff = slot ? d.extras?.[slot.key] : undefined;
  return { party: d.party, staff: staff && staff !== slot?.anyValue ? staff : undefined, urgent: !!d.extras?.priority };
}

function oneOf(state: DeskState) {
  return state.offered.length === 1 ? "Would that work?" : "Would one of those work?";
}

/** The booking read back before it's made: "a sports massage, 60 minutes, at 10 AM on Monday…". */
function summaryOf(state: DeskState, svc: ServiceInfo, ctx: DeskContext) {
  const r = rulesOf(ctx);
  const d = state.draft;
  const windows = r.scheduling.type === "windows";
  const parts: string[] = [];
  if (r.party) parts.push(`a table for ${d.party}`);
  else if (d.extras?.priority && r.urgent) parts.push(`an emergency ${svc.name.toLowerCase()}`);
  else parts.push(windows ? withArticle(svc.name) : `${withArticle(svc.name)}, ${svc.minutes} minutes`);
  const phrase = (c: ChoiceSlot) => {
    const v = d.extras?.[c.key];
    if (!v || v === c.anyValue) return null;
    const o = c.options.find((x) => x.value === v);
    return o?.phrase ?? c.phrase.replace("{v}", c.phrase.startsWith("{v}") ? v.toLowerCase() : v);
  };
  for (const c of r.choices.filter((c) => c.when === "before")) {
    const p = phrase(c);
    if (p) parts.push(p);
  }
  let head = parts.join(", ");
  if (d.address) head += ` at ${d.address}`;
  const tail: string[] = [atWhen(d.day!, d.time!, ctx)];
  for (const c of r.choices.filter((c) => c.when === "after")) {
    const p = phrase(c);
    if (p) tail.push(p);
  }
  if (d.extras?.priority && r.urgent) tail.push(`with the $${r.urgent.fee} emergency call-out fee`);
  return `${head}, ${tail.join(", ")}`;
}

/**
 * Moves a booking (new or being moved) forward: checks what's missing or
 * wrong and asks for the next thing. `lead` is said first.
 */
function advance(state: DeskState, ctx: DeskContext, lead = ""): Out {
  const r = rulesOf(ctx);
  const d = state.draft;
  // An emergency is said once, the first time it comes up.
  if (d.extras?.priority && r.urgent && !state.said?.includes("urgent")) {
    state.said = [...(state.said ?? []), "urgent"];
    lead = `${lead} ${r.urgent.lead}`.trim();
  }
  const say = (text: string) => ({ reply: `${lead}${lead && !lead.endsWith(" ") ? " " : ""}${text}`.trim(), events: [] as DeskEvent[] });
  // A business with one kind of booking (a restaurant's table) doesn't ask which.
  if (!d.serviceId && ctx.services.length === 1) {
    d.serviceId = ctx.services[0].id;
    d.serviceName = ctx.services[0].name;
  }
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
  if (r.party && !d.party) {
    set(state, "party");
    return say(prompt("party", state, ctx));
  }
  if (r.party && d.party && d.party > r.party.max) {
    state.note = `a booking for a group of ${d.party}`;
    state.resume = null;
    set(state, "callbackOffer");
    return say(`${r.party.largeGroup} Would you like them to call you back?`);
  }
  if (r.address && !d.address) {
    set(state, "address");
    return say(prompt("address", state, ctx));
  }
  for (const c of r.choices.filter((c) => c.when === "before")) {
    if (!d.extras?.[c.key]) {
      state.choiceKey = c.key;
      set(state, "choice");
      return say(c.prompt);
    }
  }
  const need = needOf(state, ctx);
  // An emergency with no day yet: the first day with a free window, earliest first.
  if (need.urgent && !d.day) {
    for (let i = 0; i < 8; i++) {
      const day = addDays(today(ctx), i);
      if (freeTimes(day, svc.minutes, ctx, 0, 24 * 60, ignore, need).length) {
        d.day = day;
        break;
      }
    }
    if (d.day && d.time === undefined && !state.range) state.range = { from: 0, to: 24 * 60, label: "earliest" };
  }
  if (!d.day) {
    set(state, "date");
    return say(prompt("date", state, ctx));
  }
  const hours = ctx.hours[weekdayOf(d.day)];
  if (!hours) {
    const next = firstOpenDay(d.day, ctx);
    const alts = alternatives(next, d.time ?? state.range?.from ?? 9 * 60, svc.minutes, ctx, ignore, 3, need);
    const closedDay = WEEKDAYS[weekdayOf(d.day)];
    d.day = undefined;
    d.time = undefined;
    if (!alts.length) {
      set(state, "date");
      return say(`Sorry, we're closed on ${closedDay}s. Which other day would suit you?`);
    }
    state.offered = alts;
    set(state, "pickAlt");
    return say(`Sorry, we're closed on ${closedDay}s. The nearest free times are ${offerText(alts, ctx)}. ${oneOf(state)}`);
  }
  if (d.time === undefined) {
    if (state.range) {
      const rg = state.range;
      const earliest = rg.label === "earliest";
      const inRange = earliest ? freeTimes(d.day, svc.minutes, ctx, 0, 24 * 60, ignore, need).slice(0, 3).map((time) => ({ day: d.day!, time })) : suggestions(d.day, svc.minutes, ctx, rg.from, rg.to, ignore, need);
      state.range = undefined;
      if (inRange.length) {
        state.offered = inRange;
        set(state, "pickAlt");
        const label = earliest ? "The earliest I have" : `${rg.label.startsWith("after") ? `After ${spokenTime(rg.from)}` : rg.label.startsWith("before") ? `Before ${spokenTime(rg.to)}` : cap(rg.label)} ${onDay(d.day, ctx)}, I have`;
        const times = offerText(inRange, ctx).replace(` ${onDay(d.day, ctx)}`, "");
        const ask = inRange.length === 1 ? "Would that work?" : "Which would you like?";
        return say(earliest ? `${label} ${onDay(d.day, ctx)} is ${times}. ${ask}` : `${label} ${times}. ${ask}`);
      }
      const alts = alternatives(d.day, rg.from, svc.minutes, ctx, ignore, 3, need);
      if (alts.length) {
        state.offered = alts;
        set(state, "pickAlt");
        return say(`Sorry, nothing's free ${rg.label.startsWith("after") || rg.label.startsWith("before") ? "then" : rg.label} ${onDay(d.day, ctx)}. I could do ${offerText(alts, ctx)}. ${oneOf(state)}`);
      }
    }
    const options = suggestions(d.day, svc.minutes, ctx, 0, 24 * 60, ignore, need);
    if (!options.length) {
      const alts = alternatives(d.day, 9 * 60, svc.minutes, ctx, ignore, 3, need);
      const full = dayLabel(d.day, ctx);
      d.day = undefined;
      if (!alts.length) {
        set(state, "date");
        return say(`Sorry, ${full} is fully booked. Which other day would suit you?`);
      }
      state.offered = alts;
      set(state, "pickAlt");
      return say(`Sorry, ${full} is fully booked${need.staff ? ` for ${need.staff}` : ""}. The next free times are ${offerText(alts, ctx)}. ${oneOf(state)}`);
    }
    state.offered = options;
    set(state, "time");
    return say(`${r.words.timeAsk} ${onDay(d.day, ctx)}? I have ${offerText(options, ctx).replace(` ${onDay(d.day, ctx)}`, "")} free.`);
  }

  const problem = slotProblem(d.day, d.time, svc.minutes, ctx, ignore, need);
  if (problem) {
    const asked = slotLabel(d.time, ctx);
    const alts = alternatives(d.day, d.time, svc.minutes, ctx, ignore, 3, need);
    const taken =
      r.scheduling.type === "covers"
        ? `Sorry, we don't have a table for ${d.party} at ${asked} ${onDay(d.day, ctx)}.`
        : r.scheduling.type === "windows"
          ? `Sorry, the ${asked} window ${onDay(d.day, ctx)} is fully booked.`
          : need.staff
            ? `Sorry, ${need.staff} is already booked at ${asked} ${onDay(d.day, ctx)}.`
            : `Sorry, ${asked} ${onDay(d.day, ctx)} is already taken.`;
    const why =
      problem === "taken"
        ? taken
        : problem === "beforeOpen"
          ? `Sorry, we open at ${spokenTime(hours.open)} ${onDay(d.day, ctx)}.`
          : problem === "afterClose"
            ? `Sorry, we close at ${spokenTime(hours.close)} ${onDay(d.day, ctx)}, so ${r.words.lastStart.replace("{service}", withArticle(svc.name)).replace("{time}", spokenTime(hours.close - svc.minutes))}.`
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
    return say(`${why} I have ${offerText(alts, ctx)}. ${oneOf(state)}`);
  }

  if (state.mode === "reschedule") {
    const b = state.target ? bookingFor(state.target.ref, ctx) : undefined;
    set(state, "confirm");
    return say(`So I'll move your ${b ? bookingLabel(b) : svc.name.toLowerCase()} from ${b ? bookingWhen(b, ctx) : "its current time"} to ${whenPhrase(d.day, d.time, ctx)}. Shall I go ahead?`);
  }

  const after = r.choices.filter((c) => c.when === "after");
  for (const c of after) {
    if (!d.extras?.[c.key]) {
      state.choiceKey = c.key;
      set(state, "choice");
      return say(`Great, ${whenPhrase(d.day, d.time, ctx)} is free. ${c.prompt}`);
    }
  }
  if (!d.name) {
    if (state.caller.name) d.name = state.caller.name;
    else {
      set(state, "name");
      return say(after.length ? "Lovely. Can I take your name, please?" : `Great, ${whenPhrase(d.day, d.time, ctx)} is free. Can I take your name, please?`);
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
  return say(`So that's ${summaryOf(state, svc, ctx)}, for ${d.name}, and I'll text ${formatPhone(d.phone)}. Shall I book it?`);
}

/** Put what the caller said into the booking being made. Returns the fields that changed. */
function applyFound(state: DeskState, f: Found, ctx: DeskContext, opts: { allowService: boolean }) {
  const d = state.draft;
  const r = rulesOf(ctx);
  const changed: string[] = [];
  if (f.service && opts.allowService && f.service.id !== d.serviceId) {
    if (d.serviceId) changed.push("service");
    d.serviceId = f.service.id;
    d.serviceName = f.service.name;
  }
  if (f.party && f.party !== d.party) {
    if (d.party) changed.push("party");
    d.party = f.party;
  }
  if (f.address && f.address !== d.address) {
    if (d.address) changed.push("address");
    d.address = f.address;
  }
  for (const [k, v] of Object.entries(f.choices)) {
    if (d.extras?.[k] === v) continue;
    if (d.extras?.[k]) changed.push(k);
    d.extras = { ...d.extras, [k]: v };
  }
  if (f.urgent && r.urgent && !d.extras?.priority) d.extras = { ...d.extras, priority: r.urgent.label };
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
      // "The afternoon" while choosing between times offered on one day means that day.
      if (!f.day && !d.day && state.offered.length && new Set(state.offered.map((o) => o.day)).size === 1) d.day = state.offered[0].day;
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
  return !!(f.service || f.day || f.time || f.party);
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
  const r = /\b(about|regarding|concerning|because)\b/i.test(text) ? reasonFrom(text) : state.note;
  state.note = undefined;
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
  const when = open ? `${cap(rulesOf(ctx).words.place)} is closed right now, so they'll call you after we open at ${spokenWhen(open.day, open.time, today(ctx))}.` : "They'll call you as soon as they're free.";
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
  const intro = `Thanks, ${firstName(b.name)}. I can see your ${bookingLabel(b)} ${bookingAt(b, ctx)}.`;
  if (state.mode === "cancel") {
    set(state, "cancelConfirm");
    return { reply: `${lead} ${intro} Would you like me to cancel it?`.trim(), events: [] };
  }
  const { address, ...extras } = b.details ?? {};
  state.draft = { ...state.draft, serviceId: svc?.id, serviceName: b.serviceName, name: b.name, phone: b.phone, party: b.partySize ?? undefined, address, extras };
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
    return { reply: `Sorry, I didn't quite catch that. I can ${rulesOf(ctx).words.canDo}. What would you like to do?`, events: [] };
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
  const r = rulesOf(ctx);
  const text = utterance.trim().slice(0, 500);
  if (state.ended) return finish(state, "This call has ended.", [], "ended");
  if (!text) {
    const m = miss(state, ctx);
    return finish(state, m.reply.replace("Sorry, I didn't quite catch that.", "Sorry, I didn't hear anything."), [], "silence");
  }

  // Safety first: some words get advice straight away, whatever else is going on.
  for (const s of r.safety ?? []) {
    if (new RegExp(s.pattern).test(normalize(text))) {
      if (!state.topics.includes("Safety")) state.topics.push("Safety");
      state.mode = "idle";
      set(state, "anythingElse");
      return finish(state, `${s.text} Once you're safe, I can book a technician or take a message. Is there anything else I can help with?`, [{ type: "question.answered", topic: "Safety", question: text }], "safety");
    }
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
    (state.awaiting === "ref" && !!f.ref) ||
    (state.awaiting === "reason" && state.mode === "callback") ||
    (state.awaiting === "party" && !!f.party) ||
    (state.awaiting === "address" && !!f.address) ||
    (state.awaiting === "choice" && !!state.choiceKey && !!f.choices[state.choiceKey]);
  // "Can someone come on Monday for a leaking tap?" is a booking, not a question.
  const askingToBook = intent === "question" && !inFlow && !!f.service && !!(f.day || f.time) && !asksForDetail(text) && !PRICE.test(normalize(text)) && !HOURS.test(normalize(text));
  if (intent === "question" && !slotAnswer && !askingToBook) {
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
      const back = prompt(state.awaiting, state, ctx);
      return out({ reply: `${q.answer} Now, ${back.charAt(0).toLowerCase()}${back.slice(1)}`, events: q.events });
    }
    const svc = findService(text, ctx.services);
    if (svc && PRICE.test(normalize(text)) && ctx.services.length > 1) {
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
      if (changed.length || hasBookingDetail(f) || f.name || f.phone || f.address) return out(advance(state, ctx, "Okay."), "change");
      if (/\b(time|window)\b/.test(t)) {
        state.draft.time = undefined;
        return out(advance(state, ctx, "Sure."), "change");
      }
      if (/\b(day|date)\b/.test(t)) {
        state.draft.day = undefined;
        state.draft.time = undefined;
        return out(advance(state, ctx, "Sure."), "change");
      }
      if (/\b(service|treatment|appointment type|type|job)\b/.test(t) && state.mode === "booking" && ctx.services.length > 1) {
        state.draft.serviceId = undefined;
        return out(advance(state, ctx, "Sure."), "change");
      }
      if (r.party && /\b(people|guests|party|number of)\b/.test(t)) {
        state.draft.party = undefined;
        return out(advance(state, ctx, "Sure."), "change");
      }
      if (r.address && /\b(address|street)\b/.test(t)) {
        state.draft.address = undefined;
        return out(advance(state, ctx, "Sure."), "change");
      }
      for (const c of r.choices) {
        if (new RegExp(`\\b(${c.label.toLowerCase()}|${c.key})\\b`).test(t)) {
          const extras = { ...state.draft.extras };
          delete extras[c.key];
          state.draft.extras = extras;
          return out(advance(state, ctx, "Sure."), "change");
        }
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
    case "party":
    case "address":
    case "choice":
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
          return out(advance(state, ctx, `${cap(withArticle(svc.name))}, great.`), "pick");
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
        const windows = r.scheduling.type === "windows";
        if (state.awaiting === "pickAlt" && /\b(later|anything later|something later)\b/.test(t) && state.offered.length) {
          const last = state.offered[state.offered.length - 1];
          state.draft.day = last.day;
          const from = last.time + (windows ? 60 : r.step);
          state.range = { from, to: 24 * 60, label: `after ${from}` };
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
      const offeredBefore = state.offered;
      const changed = applyFound(state, f, ctx, { allowService: state.mode === "booking" });
      // A detail like a seating preference given while choosing between offered times keeps those times.
      if (state.awaiting === "pickAlt" && offeredBefore.length && !f.day && !f.time && !f.party && !f.service && JSON.stringify(state.draft) !== before) {
        state.offered = offeredBefore;
        state.misses = 0;
        return out({ reply: `Noted. ${prompt("pickAlt", state, ctx)}`, events: [] }, "details");
      }
      if (state.awaiting === "phone" && !f.phone && /\d/.test(text)) {
        return out({ reply: "Sorry, I didn't get the whole number. Could you say it again, digit by digit?", events: [] });
      }
      if (JSON.stringify(state.draft) !== before || state.range) {
        state.misses = 0;
        return out(advance(state, ctx, changed.length ? "No problem." : ""), intent === "unknown" ? "details" : intent);
      }
      if ((intent === "book" || intent === "yes") && state.awaiting !== "choice" && state.awaiting !== "party" && state.awaiting !== "address") return out(advance(state, ctx), intent);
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
        state.note = undefined;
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
      return out(startCallback(state, ctx, text, open ? `Of course. ${cap(r.words.place)} is closed right now, so I'll take a message for the team.` : `Of course. ${r.words.team}, so I'll take a message and have someone call you back.`));
    }
    case "book":
    default: {
      if (intent === "book" || hasBookingDetail(f) || (f.urgent && !!r.urgent)) {
        state.mode = "booking";
        state.draft = { name: state.caller.name, phone: state.caller.phone };
        state.target = undefined;
        state.offered = [];
        state.range = undefined;
        state.said = [];
        applyFound(state, f, ctx, { allowService: true });
        const lead = f.service || f.day || f.time || f.party || f.urgent ? "" : "Sure, I can help you book.";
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
            ? r.words.joke
            : `I'm the virtual front desk for ${ctx.businessName}. I can ${r.words.canDo}. How can I help?`;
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

/** The details saved with a booking: the address, choices and priority. */
function detailsOf(d: DeskState["draft"]) {
  const details: Record<string, string> = { ...(d.extras ?? {}) };
  if (d.address) details.address = d.address;
  return details;
}

function book(state: DeskState, ctx: DeskContext): Out {
  const r = rulesOf(ctx);
  const d = state.draft;
  const svc = service(ctx, d.serviceId);
  if (!svc || !d.day || d.time === undefined || !d.name || !d.phone) return advance(state, ctx);
  const need = needOf(state, ctx);
  if (slotProblem(d.day, d.time, svc.minutes, ctx, undefined, need)) return advance(state, ctx, "Oh, I'm sorry, that time has just been taken.");
  const start = zonedToUtc(d.day, d.time, ctx.tz);
  const end = new Date(start.getTime() + svc.minutes * 60_000);
  const ref = makeRef(ctx);
  const details = detailsOf(d);
  const staff = assignStaff(start, end, need, ctx.bookings, r);
  const slot = staffSlot(r);
  if (staff && slot) details[slot.key] = staff;
  const when = whenPhrase(d.day, d.time, ctx);
  state.mode = "idle";
  state.caller = { name: d.name, phone: d.phone };
  state.draft = { ...d, extras: { ...d.extras, ...(staff && slot ? { [slot.key]: staff } : {}) } };
  state.offered = [];
  set(state, "anythingElse");
  return {
    reply: `You're all booked${staff ? ` with ${staff}` : ""} for ${when}. Your reference is ${ref}. I'll text a confirmation to ${formatPhone(d.phone)}. Is there anything else I can help with?`,
    events: [{ type: "booking.created", ref, serviceId: svc.id, serviceName: svc.name, start, end, name: d.name, phone: d.phone, ...(d.party ? { partySize: d.party } : {}), ...(Object.keys(details).length ? { details } : {}) }],
  };
}

function moveBooking(state: DeskState, ctx: DeskContext): Out {
  const d = state.draft;
  const b = state.target ? bookingFor(state.target.ref, ctx) : undefined;
  const svc = service(ctx, d.serviceId) ?? ctx.services.find((s) => s.name === b?.serviceName);
  if (!b || !svc || !d.day || d.time === undefined) return advance(state, ctx);
  const need = needOf(state, ctx);
  if (slotProblem(d.day, d.time, svc.minutes, ctx, b.ref, need)) return advance(state, ctx, "Oh, I'm sorry, that time has just been taken.");
  const start = zonedToUtc(d.day, d.time, ctx.tz);
  const end = new Date(start.getTime() + svc.minutes * 60_000);
  const details = detailsOf(d);
  state.mode = "idle";
  state.target = undefined;
  set(state, "anythingElse");
  return {
    reply: `All done. Your ${bookingLabel(b)} is now ${atWhen(d.day, d.time, ctx)}, and your reference stays ${b.ref}. I'll text you the new time. Is there anything else I can help with?`,
    events: [{ type: "booking.rescheduled", ref: b.ref, serviceName: b.serviceName, start, end, name: b.name, phone: b.phone, previousStart: b.start, ...(Object.keys(details).length ? { details } : {}) }],
  };
}

function cancelBooking(state: DeskState, ctx: DeskContext): Out {
  const b = state.target ? bookingFor(state.target.ref, ctx) : undefined;
  if (!b) {
    state.mode = "idle";
    set(state, "anythingElse");
    return { reply: "Sorry, I couldn't find that booking any more. Is there anything else I can help with?", events: [] };
  }
  const late = rulesOf(ctx).words.lateCancel;
  const isLate = !!late && b.start.getTime() - ctx.now.getTime() < late.hours * 3_600_000;
  const svc = ctx.services.find((s) => s.name === b.serviceName);
  const { address, ...extras } = b.details ?? {};
  state.mode = "idle";
  state.target = undefined;
  state.draft = svc ? { serviceId: svc.id, serviceName: svc.name, name: b.name, phone: b.phone, party: b.partySize ?? undefined, address, extras } : {};
  set(state, svc ? "offerBook" : "anythingElse");
  return {
    reply: `Done. Your ${bookingLabel(b)} ${bookingAt(b, ctx)} is cancelled.${isLate && late ? ` ${late.text}` : ""} ${svc ? "Would you like to book another time instead?" : "Is there anything else I can help with?"}`,
    events: [{ type: "booking.cancelled", ref: b.ref, serviceName: b.serviceName, start: b.start, name: b.name, phone: b.phone, ...(b.partySize ? { partySize: b.partySize } : {}) }],
  };
}

/** Apply a turn's events to a list of bookings (used by tests, the demo data and the call store). */
export function applyEvents(bookings: ExistingBooking[], events: DeskEvent[]) {
  for (const e of events) {
    if (e.type === "booking.created") bookings.push({ ref: e.ref, serviceName: e.serviceName, start: e.start, end: e.end, name: e.name, phone: e.phone, status: "Confirmed", partySize: e.partySize ?? null, details: e.details ?? {} });
    if (e.type === "booking.rescheduled") {
      const b = bookings.find((x) => x.ref === e.ref);
      if (b) {
        b.start = e.start;
        b.end = e.end;
        if (e.details) b.details = e.details;
      }
    }
    if (e.type === "booking.cancelled") {
      const b = bookings.find((x) => x.ref === e.ref);
      if (b) b.status = "Cancelled";
    }
  }
  return bookings;
}
