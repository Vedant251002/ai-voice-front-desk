// Short written forms of a booking for texts, summaries and the dashboard,
// following the kind of business: "Sports massage on Mon 28 Dec at 5 PM",
// "table for 4 on Sat 26 Dec at 7 PM", "Plumbing visit on Mon 28 Dec, 8 AM–12 PM".
import { rulesFor } from "./profiles";
import { shortDay, spokenTime, toLocal } from "./time";
import type { Rules } from "./types";

export type BookingLike = { serviceName: string; start: Date; partySize?: number | null; details?: Record<string, string> | string | null };

export function detailsOf(b: BookingLike): Record<string, string> {
  if (!b.details) return {};
  if (typeof b.details === "string") {
    try {
      return JSON.parse(b.details) as Record<string, string>;
    } catch {
      return {};
    }
  }
  return b.details;
}

/** "8 AM–12 PM" when the time starts an arrival window, otherwise "5 PM". */
export function timeText(minutes: number, rules: Rules = rulesFor("clinic")) {
  const s = rules.scheduling;
  const w = s.type === "windows" ? s.windows.find((x) => x.from === minutes) : undefined;
  return w ? `${spokenTime(w.from)}–${spokenTime(w.to)}` : spokenTime(minutes);
}

/** "Mon 28 Dec at 5 PM" or "Mon 28 Dec, 8 AM–12 PM". */
export function whenText(d: Date, tz: string, rules: Rules = rulesFor("clinic")) {
  const l = toLocal(d, tz);
  const windows = rules.scheduling.type === "windows";
  return `${shortDay(l.day)}${windows ? ", " : " at "}${timeText(l.minutes, rules)}`;
}

/** The chosen details as phrases: "with Maya", "by video call", "window seating", "at 42 Maple Avenue". */
export function detailPhrases(b: BookingLike, rules: Rules = rulesFor("clinic")) {
  const d = detailsOf(b);
  const out: string[] = [];
  for (const c of rules.choices) {
    const v = d[c.key];
    if (!v || v === c.anyValue) continue;
    const o = c.options.find((x) => x.value === v);
    out.push(o?.phrase ?? c.phrase.replace("{v}", c.phrase.startsWith("{v}") ? v.toLowerCase() : v));
  }
  if (d.address) out.push(`at ${d.address}`);
  return out;
}

/** "a Sports massage", "a table for 4", "an emergency Plumbing visit", "Highlights". */
export function whatText(b: BookingLike) {
  if (b.partySize) return `a table for ${b.partySize}`;
  const d = detailsOf(b);
  if (d.priority) return `an emergency ${b.serviceName.toLowerCase()}`;
  const n = b.serviceName;
  if (/needling$/i.test(n) || (/s$/i.test(n) && !/ss$/i.test(n))) return n;
  return `${/^[aeiou]/i.test(n) ? "an" : "a"} ${n}`;
}

/** A one-line description for lists: "Table for 4 · Window seating". */
export function bookingTitle(b: BookingLike, rules: Rules = rulesFor("clinic")) {
  const d = detailsOf(b);
  const base = b.partySize ? `Table for ${b.partySize}` : b.serviceName;
  const extras = rules.choices.map((c) => d[c.key]).filter((v) => v && !rules.choices.some((c) => c.anyValue === v));
  return [d.priority ? `${base} (emergency)` : base, ...extras].join(" · ");
}

/** Details after the booking's name: "with Maya", "by video call", "(window seating)". */
export function detailSuffix(phrases: string[]) {
  return phrases.map((p) => (/^(with|by|in|at) /.test(p) ? ` ${p}` : ` (${p})`)).join("");
}
