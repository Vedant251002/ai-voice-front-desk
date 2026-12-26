// Dates and times in the clinic's own time zone, without extra libraries.
// Inside the desk a day is a "YYYY-MM-DD" string and a time is minutes after
// midnight, both in the clinic's local time. Instants (Date) are only used to
// store bookings and compare them.

export const DEFAULT_TZ = "America/Toronto";

export function appTimeZone() {
  return process.env.APP_TIME_ZONE || DEFAULT_TZ;
}

export type LocalParts = { y: number; m: number; d: number; hh: number; mm: number; weekday: number };

const formatters = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(tz, f);
  }
  return f;
}

/** The wall-clock parts of an instant in a time zone. */
export function localParts(date: Date, tz: string): LocalParts {
  const parts = Object.fromEntries(fmt(tz).formatToParts(date).map((p) => [p.type, p.value]));
  const y = Number(parts.year);
  const m = Number(parts.month);
  const d = Number(parts.day);
  const hh = Number(parts.hour) % 24;
  const mm = Number(parts.minute);
  return { y, m, d, hh, mm, weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

function offsetAt(instant: number, tz: string) {
  const p = localParts(new Date(instant), tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, new Date(instant).getUTCSeconds());
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/** The instant of a local wall-clock time in a time zone (handles daylight saving). */
export function zonedToUtc(day: string, minutes: number, tz: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, Math.floor(minutes / 60), minutes % 60);
  let t = guess - offsetAt(guess, tz);
  const second = guess - offsetAt(t, tz);
  if (second !== t) t = second;
  return new Date(t);
}

export function dayString(y: number, m: number, d: number) {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** The local day and minutes of an instant. */
export function toLocal(date: Date, tz: string) {
  const p = localParts(date, tz);
  return { day: dayString(p.y, p.m, p.d), minutes: p.hh * 60 + p.mm, weekday: p.weekday };
}

export function addDays(day: string, n: number) {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return dayString(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

export function weekdayOf(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function daysBetween(a: string, b: string) {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "Monday, December 29" (spoken form). */
export function spokenDay(day: string) {
  const [, m, d] = day.split("-").map(Number);
  return `${WEEKDAYS[weekdayOf(day)]}, ${MONTHS[m - 1]} ${d}`;
}

/** "Mon 29 Dec" (short written form). */
export function shortDay(day: string) {
  const [, m, d] = day.split("-").map(Number);
  return `${WEEKDAYS[weekdayOf(day)].slice(0, 3)} ${d} ${MONTHS[m - 1].slice(0, 3)}`;
}

/** "5 PM", "5:30 PM", "12 PM". */
export function spokenTime(minutes: number) {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  const suffix = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${h12}:${String(m).padStart(2, "0")} ${suffix}` : `${h12} ${suffix}`;
}

/** "5 PM on Monday, December 29", or "5 PM today" / "5 PM tomorrow, Monday, December 29". */
export function spokenWhen(day: string, minutes: number, today?: string) {
  const time = spokenTime(minutes);
  if (today && day === today) return `${time} today`;
  if (today && day === addDays(today, 1)) return `${time} tomorrow, ${spokenDay(day)}`;
  return `${time} on ${spokenDay(day)}`;
}

export function hhmm(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export function parseHhmm(s: string) {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + (m || 0);
}
