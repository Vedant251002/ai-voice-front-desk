// Pulls the details of a booking out of what a caller says: the service, the
// day, the time, a name, a phone number and a booking reference. Works on
// speech-to-text output, so it accepts numbers written as digits or words.
import { addDays, dayString, weekdayOf } from "./time";
import type { ChoiceSlot, ServiceInfo } from "./types";

/** Lower case, plain apostrophes, "p.m." → "pm", single spaces. */
export function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/\b([ap])\.\s?m\.?/g, "$1m")
    .replace(/o'clock/g, "oclock")
    .replace(/[“”"!?;]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50 };

/** "five thirty" → "5:30", "half past four" → "4:30", "quarter to ten" → "9:45", other number words → digits. */
export function numberWordsToDigits(t: string) {
  let s = t.replace(/\b(twenty|thirty|forty|fifty)[\s-](one|two|three|four|five|six|seven|eight|nine)\b/g, (_m, a: string, b: string) => String(TENS[a] + UNITS[b]));
  s = s.replace(/\b(twenty|thirty|forty|fifty)\b/g, (m) => String(TENS[m]));
  s = s.replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)\b/g, (m) => String(UNITS[m]));
  return s;
}

function timeWords(n: string) {
  return n
    .replace(/\bhalf past (\d{1,2})\b/g, "$1:30")
    .replace(/\bhalf (\d{1,2})\b/g, "$1:30")
    .replace(/\b(?:a )?quarter past (\d{1,2})\b/g, "$1:15")
    .replace(/\b(?:a )?quarter (?:to|of) (\d{1,2})\b/g, (_m, h: string) => `${(Number(h) + 11) % 12 || 12}:45`)
    .replace(/\b(5|10|20|25) (?:minutes )?past (\d{1,2})\b/g, (_m, mm: string, h: string) => `${h}:${mm.padStart(2, "0")}`)
    .replace(/\b(5|10|20|25) (?:minutes )?to (\d{1,2})\b/g, (_m, mm: string, h: string) => `${(Number(h) + 11) % 12 || 12}:${60 - Number(mm)}`)
    // "five thirty" said aloud becomes "5 30".
    .replace(/\b(\d{1,2}) (00|15|30|45)\b(?! ?(?:minutes|min|mins|days))/g, "$1:$2");
}

// ---------------------------------------------------------------- services

/**
 * The service a caller names. The longest matching name or keyword wins.
 * Keywords starting with "~" (symptoms such as "back pain") only count when no
 * service is named outright, so "a massage for my back pain" is a massage.
 */
export function findService(text: string, services: ServiceInfo[]) {
  const t = ` ${normalize(text).replace(/[-/]/g, " ")} `;
  let best: { service: ServiceInfo; score: number } | null = null;
  for (const s of services) {
    for (const k of [s.name, ...s.keywords]) {
      const weak = k.startsWith("~");
      const key = k.replace(/^~/, "").toLowerCase().replace(/[-/]/g, " ").trim();
      if (!key) continue;
      const re = new RegExp(`[^a-z]${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+")}[^a-z]`);
      const score = key.length + (weak ? 0 : 100);
      if (re.test(t) && (!best || score > best.score)) best = { service: s, score };
    }
  }
  return best?.service ?? null;
}

// ---------------------------------------------------------------- dates

const WEEKDAY_RE = /\b(?:(next|this|coming)\s+)?(mon|tue|tues|wed|weds|thu|thur|thurs|fri|sat|sun)(?:day|nesday|sday|urday|rsday)?\b/;
const WEEKDAY_INDEX: Record<string, number> = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, weds: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };
const MONTH_RE = "(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)";
const MONTH_INDEX: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function validDate(y: number, m: number, d: number) {
  const t = new Date(Date.UTC(y, m - 1, d));
  return m >= 1 && m <= 12 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** The next date with this month and day, this year or next. */
function nextMonthDay(m: number, d: number, today: string) {
  const year = Number(today.slice(0, 4));
  for (const y of [year, year + 1]) {
    if (!validDate(y, m, d)) continue;
    const day = dayString(y, m, d);
    if (day >= today) return day;
  }
  return null;
}

/**
 * The day a caller means, as "YYYY-MM-DD" in the clinic's time zone.
 * `today` is the clinic's current local day.
 */
export function parseDate(text: string, today: string): string | null {
  const t = numberWordsToDigits(normalize(text));
  if (/\bday after (tomorrow|tmrw)\b/.test(t)) return addDays(today, 2);
  if (/\b(tomorrow|tmrw|tomorow|tomorrows)\b/.test(t)) return addDays(today, 1);
  if (/\b(today|tonight|this (morning|afternoon|evening)|later on today|right now)\b/.test(t)) return today;

  // "December 30", "Dec 30th", "30 December", "the 30th of December".
  let m = new RegExp(`\\b${MONTH_RE}\\.?\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\b`).exec(t);
  if (m) return nextMonthDay(MONTH_INDEX[m[1].slice(0, 3)], Number(m[2]), today);
  m = new RegExp(`\\b(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}\\b`).exec(t);
  if (m) return nextMonthDay(MONTH_INDEX[m[2].slice(0, 3)], Number(m[1]), today);

  // "30/12" (day first), "12/30" when the second number can only be a day.
  m = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(t);
  if (m) {
    let d = Number(m[1]);
    let mo = Number(m[2]);
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    if (m[3]) {
      const y = Number(m[3].length === 2 ? `20${m[3]}` : m[3]);
      return validDate(y, mo, d) ? dayString(y, mo, d) : null;
    }
    return nextMonthDay(mo, d, today);
  }

  // Weekday names.
  m = WEEKDAY_RE.exec(t);
  if (m) {
    const target = WEEKDAY_INDEX[m[2]];
    const w = weekdayOf(today);
    let delta = (target - w + 7) % 7;
    if (m[1] === "this") return addDays(today, delta);
    if (delta === 0) delta = 7;
    if (m[1] === "next") {
      // "next Friday" said early in the week means the Friday of next week.
      const mondayIndex = (w + 6) % 7;
      if (mondayIndex + delta <= 6) delta += 7;
    }
    return addDays(today, delta);
  }
  if (/\b(weekend)\b/.test(t)) return addDays(today, (6 - weekdayOf(today) + 7) % 7 || 7);

  // "the 30th", "on the 2nd".
  m = /\b(?:the\s+)?(\d{1,2})(st|nd|rd|th)\b/.exec(t) ?? /\bon the (\d{1,2})\b/.exec(t);
  if (m) {
    const d = Number(m[1]);
    const [y, mo] = today.split("-").map(Number);
    for (let i = 0; i < 3; i++) {
      const yy = y + Math.floor((mo - 1 + i) / 12);
      const mm = ((mo - 1 + i) % 12) + 1;
      if (!validDate(yy, mm, d)) continue;
      const day = dayString(yy, mm, d);
      if (day >= today) return day;
    }
  }
  return null;
}

// ---------------------------------------------------------------- times

export type TimeAsk = { kind: "exact"; minutes: number } | { kind: "range"; from: number; to: number; label: string };

const RANGES: [RegExp, number, number, string][] = [
  [/\b(earliest|first thing|asap|as soon as possible|soonest|first available|next available|whenever)\b/, 0, 24 * 60, "earliest"],
  [/\b(lunch|lunchtime|lunch time)\b/, 690, 810, "around lunchtime"],
  [/\b(morning)\b/, 0, 720, "in the morning"],
  [/\b(afternoon)\b/, 720, 1020, "in the afternoon"],
  [/\b(evening|tonight|after work|after 5)\b/, 1020, 24 * 60, "in the evening"],
];

/**
 * Picks AM or PM for an hour said without it, using the clinic's hours:
 * "5" means 5 PM and "9" means 9 AM at a clinic open 8 to 7.
 */
export function resolveHour(h: number, m: number, ampm: string | undefined, window: [number, number]) {
  if (ampm === "pm" && h < 12) return (h + 12) * 60 + m;
  if (ampm === "am") return (h % 12) * 60 + m;
  if (h >= 13) return h * 60 + m;
  const candidates = h === 12 ? [12 * 60 + m] : [h * 60 + m, (h + 12) * 60 + m];
  const inside = candidates.find((c) => c >= window[0] && c < window[1]);
  if (inside !== undefined) return inside;
  return h <= 7 ? (h + 12) * 60 + m : h * 60 + m;
}

/**
 * The time a caller asks for. `bare` lets a lone number count ("5"), for when
 * the desk has just asked for a time. `window` is the clinic's widest hours.
 */
export function parseTime(text: string, opts: { bare?: boolean; window?: [number, number] } = {}): TimeAsk | null {
  const window = opts.window ?? [8 * 60, 19 * 60];
  const t = timeWords(numberWordsToDigits(normalize(text)))
    // Leave out dates, phone numbers and booking references.
    .replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, " ")
    .replace(/\+?\d[\d\s().-]{6,}\d/g, (s) => (s.replace(/\D/g, "").length >= 7 ? " " : s))
    .replace(/\b(?:l\s?k|elk)[\s-]*\d{3,5}\b/g, " ")
    .replace(/\b\d{1,2}(st|nd|rd|th)\b/g, " ");
  const pod = /\b(in the evening|tonight|in the afternoon|this afternoon|this evening|pm)\b/.test(t) ? "pm" : /\b(in the morning|this morning)\b/.test(t) ? "am" : undefined;

  if (/\b(noon|midday|12 noon)\b/.test(t)) return { kind: "exact", minutes: 12 * 60 };
  if (/\bmidnight\b/.test(t)) return { kind: "exact", minutes: 0 };

  let hit: { h: number; m: number; ampm?: string; index: number; cue?: string } | null = null;
  let m = /\b(\d{1,2})[:.](\d{2})\s*(am|pm)?\b/.exec(t);
  if (m && Number(m[2]) < 60) hit = { h: Number(m[1]), m: Number(m[2]), ampm: m[3], index: m.index };
  if (!hit && (m = /\b(\d{1,2})\s*(am|pm)\b/.exec(t))) hit = { h: Number(m[1]), m: 0, ampm: m[2], index: m.index };
  if (!hit && (m = /\b(\d{1,2})\s*oclock\b/.exec(t))) hit = { h: Number(m[1]), m: 0, index: m.index };
  if (!hit && (m = /\b(at|around|about|for|say|make it|how about|what about|maybe|after|before|by|is|till|until)\s+(\d{1,2})\b(?!\s*(?:minutes|mins|min|days|weeks|people|\$|dollars))/.exec(t)))
    hit = { h: Number(m[2]), m: 0, index: m.index, cue: m[1] };
  if (!hit && (m = /\b(\d{1,2})\s*(?:instead|ish|then|works|is fine|is good|please)\b/.exec(t))) hit = { h: Number(m[1]), m: 0, index: m.index };
  if (!hit && opts.bare && (m = /(?:^|\s)(\d{1,2})(?=\s|$)/.exec(t))) hit = { h: Number(m[1]), m: 0, index: m.index };
  // Times written with a colon carry their own minutes; recheck them for a cue word before.
  if (hit && !hit.cue) {
    const before = t.slice(0, hit.index).trim().split(" ").pop();
    if (before === "after" || before === "before") hit.cue = before;
  }

  if (hit && hit.h <= 23) {
    const minutes = resolveHour(hit.h, hit.m, hit.ampm ?? pod, window);
    if (hit.cue === "after") return { kind: "range", from: minutes, to: 24 * 60, label: `after ${minutes}` };
    if (hit.cue === "before" || hit.cue === "by") return { kind: "range", from: 0, to: minutes, label: `before ${minutes}` };
    return { kind: "exact", minutes };
  }
  for (const [re, from, to, label] of RANGES) if (re.test(t)) return { kind: "range", from, to, label };
  return null;
}

// ---------------------------------------------------------------- phone numbers

function spokenDigits(t: string) {
  const digit: Record<string, string> = { zero: "0", oh: "0", o: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9" };
  const D = "(zero|oh|o|one|two|three|four|five|six|seven|eight|nine|\\d)";
  return t
    .replace(new RegExp(`\\bdouble\\s+${D}\\b`, "g"), (_m, d: string) => (digit[d] ?? d).repeat(2))
    .replace(new RegExp(`\\btriple\\s+${D}\\b`, "g"), (_m, d: string) => (digit[d] ?? d).repeat(3))
    .replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine)\b/g, (w) => digit[w])
    // "oh" counts as zero only next to other digits.
    .replace(/(\d[\s-]*)\b(oh|o)\b/g, "$10")
    .replace(/\b(oh|o)\b([\s-]*\d)/g, "0$2");
}

/** A phone number in what was said (7 to 15 digits), as the digits. */
export function findPhone(text: string): string | null {
  const t = spokenDigits(normalize(text));
  const re = /\+?\d[\d\s().-]*\d/g;
  let best: string | null = null;
  for (const m of t.matchAll(re)) {
    const digits = m[0].replace(/\D/g, "");
    if (digits.length >= 7 && digits.length <= 15 && (!best || digits.length > best.length)) best = digits;
  }
  return best;
}

/** "416-555-0199", "+44 7700 900123" style display. */
export function formatPhone(digits: string) {
  const d = digits.replace(/\D/g, "");
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length === 11 && d.startsWith("1")) return `${d.slice(1, 4)}-${d.slice(4, 7)}-${d.slice(7)}`;
  if (d.length === 7) return `${d.slice(0, 3)}-${d.slice(3)}`;
  return `+${d}`;
}

/** Two numbers are the same when their last 10 digits (or all, if shorter) match. */
export function samePhone(a: string, b: string) {
  const x = a.replace(/\D/g, "");
  const y = b.replace(/\D/g, "");
  if (x.length < 7 || y.length < 7) return false;
  const n = Math.min(10, x.length, y.length);
  return x.slice(-n) === y.slice(-n);
}

// ---------------------------------------------------------------- booking references

/** "LK-4821", "lk 4821", "L K four eight two one" → "LK-4821". Bare four digits count when `bare`. */
/** The text with any booking reference taken out (so its digits aren't read as a phone number). */
export function stripRef(text: string, prefix = "LK") {
  const p = prefix.toLowerCase().split("").join("\\s*\\.?\\s*");
  return spokenDigits(normalize(text)).replace(new RegExp(`\\b(?:${p}|elk)\\s*\\.?\\s*[-#:]?\\s*((?:\\d[\\s-]*){4})(?!\\d)`), " , ");
}

export function findRef(text: string, prefix = "LK", bare = false): string | null {
  const p = prefix.toLowerCase().split("").join("\\s*\\.?\\s*");
  const t = spokenDigits(normalize(text));
  const m = new RegExp(`\\b(?:${p}|elk)\\s*\\.?\\s*[-#:]?\\s*((?:\\d[\\s-]*){4})(?!\\d)`).exec(t);
  const digits = m?.[1].replace(/\D/g, "");
  if (digits?.length === 4) return `${prefix}-${digits}`;
  if (bare) {
    const b = /(?:^|[^\d])((?:\d[\s-]?){3}\d)(?![\d])/.exec(t);
    const d = b?.[1].replace(/\D/g, "");
    if (d?.length === 4 && !findPhone(text)) return `${prefix}-${d}`;
  }
  return null;
}

// ---------------------------------------------------------------- names

const NOT_NAME = new Set(
  (
    "yes no yeah yep nope ok okay sure sorry looking calling trying wondering interested hoping just not here fine good great a an the to and " +
    "my me i it is booking book appointment massage physio tomorrow today tonight monday tuesday wednesday thursday friday saturday sunday " +
    "january february march april may june july august september october november december morning afternoon evening noon at on in for with about " +
    "after before um uh er erm free available done back going sorted all set ready new patient still having phone number what how why when where " +
    "who can could would will do does have has there that this cancel move change reschedule actually instead please thanks thank hello hi hey bye " +
    "need want like wanted gonna call speak talk human person someone somebody correct right wrong fine perfect lovely fantastic awesome cool " +
    "first second third last one two three four five six seven eight nine ten nothing anything something calling ringing also so well oh " +
    "sports dry needling follow up session online video consult assessment insurance parking open closed yours mine his her their " +
    "under really very too much more less available busy hold wait sec second minute moment problem issue question quick confirm booked " +
    "table reservation people guests dinner lunch brunch haircut cut colour color highlights manicure facial plumber electrician handyman leak leaking " +
    "tap toilet street avenue road emergency urgent video office consultation tax return window bar dining room counter anyone any preference " +
    "in-person zoom online"
  ).split(" "),
);

function titleCase(s: string) {
  return s
    .split(/\s+/)
    .map((w) => w.split("-").map((p) => (p ? p[0].toUpperCase() + p.slice(1) : p)).join("-"))
    .join(" ");
}

function takeName(words: string[]) {
  const out: string[] = [];
  for (const w of words) {
    if (!/^[a-z][a-z'-]*$/.test(w) || NOT_NAME.has(w)) break;
    out.push(w);
    if (out.length === 3) break;
  }
  return out.length ? titleCase(out.join(" ")) : null;
}

/**
 * The caller's name. "my name is …" always counts; "this is …", "it's …",
 * "I'm …" and a bare name count when the desk has just asked for a name
 * (`asked`), or when the speech-to-text wrote the name with a capital.
 */
export function findName(text: string, asked = false): string | null {
  const original = text.replace(/[’‘`]/g, "'").replace(/[.,!?;:]+/g, " ").replace(/\s+/g, " ").trim();
  const t = original.toLowerCase();
  const strong = /\b(?:my name is|my name's|name is|name's|the name is|call me|name of|under the name|under the name of)\s+(.+)/.exec(t);
  if (strong) return takeName(strong[1].split(" "));
  const weak = /\b(?:(?:this is|it's|it is|i'm|i am|its)\s+(?:under\s+(?:the name\s+)?)?|under\s+(?:the name\s+)?)(.+)/.exec(t);
  if (weak) {
    const start = weak.index + weak[0].length - weak[1].length;
    const capitalised = /^[A-Z]/.test(original.slice(start));
    if (asked || capitalised) {
      const n = takeName(weak[1].split(" "));
      if (n) return n;
    }
  }
  if (!asked) return null;
  const fillers = /^(?:(?:yes|yeah|yep|sure|ok|okay|um|uh|er|erm|so|well|hi|hello|oh|of course|sorry|right)\s+)+/;
  const rest = t.replace(fillers, "").replace(/\s+(?:please|thanks|thank you|here)$/, "").trim();
  const words = rest.split(" ").filter(Boolean);
  if (!words.length || words.length > 3) return null;
  if (!words.every((w) => /^[a-z][a-z'-]*$/.test(w) && !NOT_NAME.has(w))) return null;
  return titleCase(words.join(" "));
}

export function firstName(name?: string | null) {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

/** Text that is only a weekday, used to tell dates from the start of a sentence. */
export function isOnlyDate(text: string, today: string) {
  return !!parseDate(text, today) && normalize(text).split(" ").length <= 3;
}

// ---------------------------------------------------------------- party size (restaurants)

const PARTY_NOUN = "(?:people|persons|person|guests|adults|of us|pax|diners|ppl|covers)";

/**
 * How many guests a table is for: "a table for 4", "six people", "party of 8",
 * "2 adults and 2 kids", "just me", "me and my wife". A bare number counts
 * when the desk has just asked (`asked`). Returns the number and the text
 * without it, so the number isn't read as a time.
 */
export function partyIn(text: string, asked = false): { n: number; rest: string } | null {
  const t = numberWordsToDigits(normalize(text)).replace(/[,]/g, " ").replace(/\s+/g, " ");
  const hit = (m: RegExpExecArray | null, n: number) => (m && n > 0 && n <= 99 ? { n, rest: `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}`.trim() } : null);
  let m = /\b(\d{1,2})\s*(?:adults?|grown ups|grownups)\s*(?:and|plus|&)\s*(\d{1,2})\s*(?:kids|children|child|kid|babies|baby|toddlers?)\b/.exec(t);
  if (m) return hit(m, Number(m[1]) + Number(m[2]));
  m = /\b(?:table|reservation|booking|res|seats?|dinner|lunch|brunch|room)\s+for\s+(\d{1,2})\b(?!\s*(?:am|pm|:\d|oclock|o'clock))/.exec(t);
  if (m) return hit(m, Number(m[1]));
  m = /\bparty of\s+(\d{1,2})\b/.exec(t);
  if (m) return hit(m, Number(m[1]));
  m = new RegExp(`\\b(\\d{1,2})\\s*${PARTY_NOUN}\\b`).exec(t);
  if (m) return hit(m, Number(m[1]));
  m = /\b(?:just (?:me|myself)|only me|by myself|on my own|table for one|solo)\b/.exec(t);
  if (m) return hit(m, 1);
  m = /\b(?:me and my \w+|my (?:wife|husband|partner|girlfriend|boyfriend|friend) and (?:me|i)|the 2 of us|a couple|couple of us)\b/.exec(t);
  if (m) return hit(m, 2);
  m = /\b(?:we are|we're|we'll be|we will be|there(?:'ll| will) be|there are|there's)\s+(\d{1,2})\b(?!\s*(?:am|pm|:\d|oclock))/.exec(t);
  if (m) return hit(m, Number(m[1]));
  if (asked) {
    m = /\bfor\s+(\d{1,2})\b(?!\s*(?:am|pm|:\d|oclock))/.exec(t);
    if (m) return hit(m, Number(m[1]));
    const nums = t.match(/\b\d{1,2}\b/g);
    if (nums && nums.length === 1 && !/\d{3,}|:\d/.test(t) && !/\b(at|around|about|am|pm|oclock|tonight|tomorrow|today|morning|afternoon|evening)\b/.test(t)) {
      m = /\b(\d{1,2})\b/.exec(t);
      return hit(m, Number(nums[0]));
    }
  }
  return null;
}

/** "for 4" with no other word, which may be a party size or a time. */
export function loosePartyIn(text: string): { n: number; rest: string } | null {
  const t = numberWordsToDigits(normalize(text));
  const m = /\bfor\s+(\d{1,2})\b(?!\s*(?:am|pm|:\d|oclock|minutes|mins|hours|weeks|days))/.exec(t);
  if (!m) return null;
  return { n: Number(m[1]), rest: `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}`.trim() };
}

// ---------------------------------------------------------------- addresses (home visits)

const STREET = "street|st|avenue|ave|road|rd|drive|dr|boulevard|blvd|lane|ln|court|ct|crescent|cres|way|place|pl|terrace|parkway|pkwy|circle|cir|square|sq|trail|grove|gardens|gdns|close|row|heights|hill";
const NOT_STREET_WORD = "(?!(?:at|on|in|for|and|or|to|tomorrow|today|tonight|am|pm|please|the morning|the afternoon)\\b)";

function titleWords(s: string) {
  return s
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (/^\d/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(" ")
    .replace(/\s+,/g, ",");
}

/**
 * A street address: "42 Maple Avenue", "233 Queen Street East, unit 4".
 * When the desk has just asked (`asked`), any reply with a house number and a
 * street name counts. Returns the address and the text without it.
 */
export function addressIn(text: string, asked = false): { address: string; rest: string } | null {
  const t = numberWordsToDigits(normalize(text)).replace(/\s*,\s*/g, " , ").replace(/\s+/g, " ");
  const word = `${NOT_STREET_WORD}[a-z][a-z'.-]*`;
  const re = new RegExp(
    `\\b(?:(?:unit|apt|apartment|suite)\\s*#?\\s*\\w+\\s*,?\\s*)?\\d{1,5}[a-z]?\\s+(?:${word}\\s+){1,3}?(?:${STREET})\\b\\.?(?:\\s+(?:east|west|north|south|e|w|n|s)\\b)?(?:\\s*,?\\s*(?:unit|apt|apartment|suite)\\s*#?\\s*\\w+)?`,
  );
  const m = re.exec(t);
  if (m) return { address: titleWords(m[0].replace(/\s*,\s*$/, "")), rest: `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}`.trim() };
  if (!asked) return null;
  const cleaned = t
    .replace(/^(?:(?:yes|yeah|sure|ok|okay|um|uh|so|it's|it is|its|the address is|address is|we're at|we are at|i'm at|i am at|i live at|we live at|at)\s+)+/, "")
    .replace(/\s*(?:please|thanks|thank you)$/, "")
    .replace(/[.]+$/, "")
    .trim();
  if (/^\d{1,5}[a-z]?\s+[a-z]/.test(cleaned) && cleaned.split(" ").length <= 8 && !/\d{6,}/.test(cleaned.replace(/\s/g, "")))
    return { address: titleWords(cleaned.replace(/\s*,\s*$/, "")), rest: "" };
  return null;
}

// ---------------------------------------------------------------- choices (stylist, seating, meeting type)

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Which option of a choice detail the caller names, e.g. a stylist "with
 * Maya", "a window table", "by video". When the desk has just asked, "no
 * preference" and similar give the slot's "any" value.
 */
export function choiceIn(text: string, slot: ChoiceSlot, asked: boolean, anyWords: string[]): string | null {
  const t = ` ${normalize(text).replace(/[.,]/g, " ").replace(/\s+/g, " ")} `;
  let best: { value: string; len: number } | null = null;
  for (const o of slot.options) {
    for (const k of [o.value, ...o.keywords]) {
      const key = escapeRe(k.toLowerCase()).replace(/ /g, "\\s+");
      const re = slot.cue && !asked ? new RegExp(`\\b(?:with|by|see|prefer|book with|booked with|ask for)\\s+${key}\\b`) : new RegExp(`(?:^|[^a-z])${key}(?:[^a-z]|$)`);
      if (re.test(t) && (!best || k.length > best.len)) best = { value: o.value, len: k.length };
    }
  }
  if (best) return best.value;
  if (asked && slot.anyValue) {
    const any = anyWords.some((w) => new RegExp(`(?:^|[^a-z])${escapeRe(w)}(?:[^a-z]|$)`).test(t));
    if (any) return slot.anyValue;
  }
  return null;
}

/** Whether the caller's words make a visit urgent. */
export function isUrgent(text: string, keywords: string[]) {
  const t = ` ${normalize(text)} `;
  return keywords.some((k) => new RegExp(`(?:^|[^a-z])${escapeRe(k)}(?:[^a-z]|$)`).test(t));
}
