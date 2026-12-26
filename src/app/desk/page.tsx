import Link from "next/link";
import { duration, OUTCOME_COLOR, OutcomePill } from "@/components/Pill";
import { prisma } from "@/lib/db";
import { currentBusiness } from "@/lib/current";
import { profileFor } from "@/lib/desk/profiles";
import { minutesText, overview } from "@/lib/desk/stats";
import { OUTCOMES } from "@/lib/desk/summary";
import { addDays, appTimeZone, shortDay, spokenDay, spokenTime, toLocal, WEEKDAYS } from "@/lib/desk/time";

export const dynamic = "force-dynamic";

function Stat({ label, value, note, accent }: { label: string; value: string | number; note: string; accent?: string }) {
  return (
    <div className="card p-4">
      <p className="label">{label}</p>
      <p className={`mt-2 text-3xl font-semibold tabular-nums ${accent ?? "text-white"}`}>{value}</p>
      <p className="mt-1 text-xs text-slate-400">{note}</p>
    </div>
  );
}

export default async function Overview({ searchParams }: { searchParams: { b?: string } }) {
  const tz = appTimeZone();
  const now = new Date();
  const since = new Date(now.getTime() - 21 * 86_400_000);
  const business = await currentBusiness(searchParams.b);
  const businessId = business?.id ?? -1;
  const words = profileFor(business?.kind).rules.words;
  const [calls, waiting, latest, hours] = await Promise.all([
    prisma.call.findMany({ where: { businessId, startedAt: { gte: since } }, select: { startedAt: true, endedAt: true, outcome: true, afterHours: true, events: true } }),
    prisma.callback.count({ where: { businessId, status: "Waiting" } }),
    prisma.call.findMany({ where: { businessId }, orderBy: { startedAt: "desc" }, take: 7 }),
    prisma.openingHours.findMany({ where: { businessId } }),
  ]);
  const s = overview(calls, now, tz);
  const open = hours.filter((h) => !h.closed);
  const openFrom = Math.min(...open.map((h) => Number(h.open.slice(0, 2))));
  const openTo = Math.max(...open.map((h) => Number(h.close.slice(0, 2))));
  const hourRange = Array.from({ length: 18 }, (_, i) => i + 6);
  const maxHour = Math.max(1, ...hourRange.map((h) => s.byHour[h]));
  const totalOutcomes = Object.values(s.outcomes).reduce((a, b) => a + b, 0) || 1;
  const today = toLocal(now, tz).day;

  // Donut segments.
  let offset = 0;
  const R = 54;
  const C = 2 * Math.PI * R;
  const segments = OUTCOMES.map((o) => {
    const frac = s.outcomes[o] / totalOutcomes;
    const seg = { o, frac, dash: frac * C, offset };
    offset += frac * C;
    return seg;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="label">
            {business?.name} · {spokenDay(today)}
          </p>
          <h1 className="mt-1 text-2xl font-semibold md:text-3xl">
            Your front desk <span className="glow-text">at a glance</span>
          </h1>
        </div>
        <p className="text-sm text-slate-400">Figures for the last 7 days unless marked.</p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Calls today" value={s.callsToday} note={`${s.callsWeek} this week`} />
        <Stat label={`${words.booking[0].toUpperCase()}${words.booking.slice(1)}s booked`} value={s.bookingsWeek} note={`${s.movedOrCancelledWeek} moved or cancelled`} accent="text-emerald-300" />
        <Stat label="Questions answered" value={s.questionsWeek} note={words.topics} accent="text-violet-300" />
        <Stat label="Call-backs waiting" value={waiting} note={waiting ? "people to ring back" : "all caught up"} accent={waiting ? "text-amber-300" : "text-white"} />
        <Stat label="Average call" value={duration(new Date(0), new Date(s.avgSeconds * 1000))} note="minutes : seconds" />
        <Stat label="After-hours calls" value={s.afterHoursWeek} note={`handled while ${words.place} was closed`} accent="text-cyan-300" />
        <div className="card col-span-2 overflow-hidden p-4">
          <div className="absolute inset-0 bg-gradient-to-br from-fuchsia-500/10 via-transparent to-cyan-500/10" />
          <div className="relative">
            <p className="label">Estimated staff time saved</p>
            <p className="glow-text mt-2 text-3xl font-semibold">{minutesText(s.minutesSavedWeek)}</p>
            <p className="mt-1 text-xs text-slate-400">About 4 minutes for each call handled, plus 2 for each booking entered.</p>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="label">Calls by hour</p>
              <p className="mt-1 text-sm text-slate-400">Last 3 weeks · {calls.length} calls</p>
            </div>
            <div className="flex gap-4 text-xs text-slate-400">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-gradient-to-t from-violet-500 to-fuchsia-400" />Opening hours</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-gradient-to-t from-sky-500 to-cyan-300" />After hours</span>
            </div>
          </div>
          <div className="mt-6 flex h-52 items-end gap-1.5">
            {hourRange.map((h) => {
              const v = s.byHour[h];
              const after = h < openFrom || h >= openTo;
              return (
                <div key={h} className="group flex h-full flex-1 flex-col items-center justify-end gap-2">
                  <span className="text-[10px] tabular-nums text-slate-400 opacity-0 transition group-hover:opacity-100">{v}</span>
                  <div
                    className={`w-full rounded-t-md bg-gradient-to-t ${after ? "from-sky-600/70 to-cyan-300 shadow-[0_0_18px_-2px] shadow-cyan-400/50" : "from-violet-600/70 to-fuchsia-400 shadow-[0_0_18px_-2px] shadow-fuchsia-500/50"}`}
                    style={{ height: `${Math.max(v ? 4 : 1, (v / maxHour) * 100)}%`, opacity: v ? 1 : 0.25 }}
                    title={`${spokenTime(h * 60)}: ${v} calls`}
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex gap-1.5 text-[10px] text-slate-500">
            {hourRange.map((h) => (
              <span key={h} className="flex-1 text-center">{h % 3 === 0 ? spokenTime(h * 60).replace(" ", "").toLowerCase() : ""}</span>
            ))}
          </div>
        </div>

        <div className="card p-5">
          <p className="label">Outcomes</p>
          <p className="mt-1 text-sm text-slate-400">Last 3 weeks</p>
          <div className="mt-4 flex items-center gap-5">
            <svg viewBox="0 0 140 140" className="h-36 w-36 shrink-0 -rotate-90">
              <circle cx="70" cy="70" r={R} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="16" />
              {segments.map((seg) =>
                seg.frac > 0 ? (
                  <circle key={seg.o} cx="70" cy="70" r={R} fill="none" stroke={OUTCOME_COLOR[seg.o]} strokeWidth="16" strokeDasharray={`${Math.max(0, seg.dash - 2)} ${C}`} strokeDashoffset={-seg.offset} style={{ filter: `drop-shadow(0 0 6px ${OUTCOME_COLOR[seg.o]}88)` }} />
                ) : null,
              )}
            </svg>
            <ul className="flex-1 space-y-1.5 text-sm">
              {OUTCOMES.map((o) => (
                <li key={o} className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: OUTCOME_COLOR[o] }} />
                  <span className="flex-1 text-slate-300">{o}</span>
                  <span className="tabular-nums text-slate-400">{s.outcomes[o]}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-5 grid grid-cols-7 gap-1">
            {s.days.map((d) => {
              const max = Math.max(1, ...s.days.map((x) => x.calls));
              return (
                <div key={d.day} className="text-center">
                  <div className="mx-auto flex h-12 w-full items-end justify-center">
                    <div className="w-3 rounded-full bg-gradient-to-t from-fuchsia-500 to-cyan-300" style={{ height: `${Math.max(8, (d.calls / max) * 100)}%`, opacity: d.calls ? 1 : 0.3 }} />
                  </div>
                  <p className="mt-1 text-[10px] text-slate-500">{d.day === today ? "Today" : WEEKDAYS[new Date(`${d.day}T12:00:00Z`).getUTCDay()].slice(0, 2)}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4">
          <p className="label">Latest calls</p>
          <Link href="/desk/calls" className="text-sm text-fuchsia-300 hover:text-fuchsia-200">
            All calls →
          </Link>
        </div>
        <ul className="divide-y divide-white/5">
          {latest.map((c) => {
            const l = toLocal(c.startedAt, tz);
            return (
              <li key={c.id}>
                <Link href={`/desk/calls/${c.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 transition hover:bg-white/[0.03]">
                  <span className="w-36 shrink-0 whitespace-nowrap text-sm text-slate-400">{l.day === today ? "Today" : l.day === addDays(today, -1) ? "Yesterday" : shortDay(l.day)} {spokenTime(l.minutes)}</span>
                  <span className="w-24 shrink-0"><OutcomePill outcome={c.outcome} /></span>
                  <span className="min-w-0 flex-1 truncate text-sm text-slate-200">{c.summary ?? "Call in progress…"}</span>
                  <span className="text-xs tabular-nums text-slate-500">{c.channel === "phone" ? "Phone" : "Website"} · {duration(c.startedAt, c.endedAt)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
