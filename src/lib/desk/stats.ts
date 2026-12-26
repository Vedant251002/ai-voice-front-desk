// Figures for the owner's overview page.
import { OUTCOMES } from "./summary";
import { addDays, toLocal } from "./time";

export type CallRow = { startedAt: Date; endedAt: Date | null; outcome: string | null; afterHours: boolean; events: string };

/** Staff minutes a handled call saves (answering and noting it), plus extra for each booking entered. */
export const MINUTES_PER_CALL = 4;
export const MINUTES_PER_BOOKING = 2;

export function overview(calls: CallRow[], now: Date, tz: string) {
  const today = toLocal(now, tz).day;
  const weekStart = addDays(today, -6);
  const dayOf = (d: Date) => toLocal(d, tz).day;
  const week = calls.filter((c) => dayOf(c.startedAt) >= weekStart);
  const count = (rows: CallRow[], type: string) => rows.reduce((n, c) => n + (JSON.parse(c.events || "[]") as { type: string }[]).filter((e) => e.type === type).length, 0);
  const ended = week.filter((c) => c.endedAt);
  const avgSeconds = ended.length ? Math.round(ended.reduce((s, c) => s + (c.endedAt!.getTime() - c.startedAt.getTime()) / 1000, 0) / ended.length) : 0;
  const handled = week.filter((c) => c.outcome && c.outcome !== "Hung up").length;
  const bookingsWeek = count(week, "booking.created");

  const byHour = Array.from({ length: 24 }, () => 0);
  for (const c of calls) byHour[Math.floor(toLocal(c.startedAt, tz).minutes / 60)]++;
  const outcomes = Object.fromEntries(OUTCOMES.map((o) => [o, calls.filter((c) => c.outcome === o).length])) as Record<string, number>;
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(weekStart, i);
    return { day: d, calls: calls.filter((c) => dayOf(c.startedAt) === d).length };
  });

  return {
    callsToday: calls.filter((c) => dayOf(c.startedAt) === today).length,
    callsWeek: week.length,
    bookingsWeek,
    questionsWeek: count(week, "question.answered"),
    movedOrCancelledWeek: count(week, "booking.rescheduled") + count(week, "booking.cancelled"),
    avgSeconds,
    afterHoursWeek: week.filter((c) => c.afterHours).length,
    minutesSavedWeek: handled * MINUTES_PER_CALL + bookingsWeek * MINUTES_PER_BOOKING,
    byHour,
    outcomes,
    days,
  };
}

export function minutesText(m: number) {
  const h = Math.floor(m / 60);
  return h ? `${h} h ${m % 60} min` : `${m} min`;
}
