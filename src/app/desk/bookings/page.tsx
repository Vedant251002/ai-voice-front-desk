import Link from "next/link";
import { cancelBooking } from "../actions";
import { Pill } from "@/components/Pill";
import { prisma } from "@/lib/db";
import { formatPhone } from "@/lib/desk/parse";
import { addDays, appTimeZone, MONTHS, parseHhmm, shortDay, spokenTime, toLocal, weekdayOf, WEEKDAYS, zonedToUtc } from "@/lib/desk/time";

export const dynamic = "force-dynamic";

const HOUR_PX = 64;
const COLORS = [
  "from-fuchsia-500/35 to-violet-500/25 ring-fuchsia-400/40 text-fuchsia-50",
  "from-cyan-500/35 to-sky-500/20 ring-cyan-400/40 text-cyan-50",
  "from-violet-500/35 to-indigo-500/25 ring-violet-400/40 text-violet-50",
  "from-emerald-500/30 to-teal-500/20 ring-emerald-400/40 text-emerald-50",
  "from-amber-500/30 to-orange-500/20 ring-amber-400/40 text-amber-50",
];

export default async function Bookings({ searchParams }: { searchParams: { week?: string } }) {
  const tz = appTimeZone();
  const offset = Math.max(-8, Math.min(8, Number(searchParams.week) || 0));
  const today = toLocal(new Date(), tz).day;
  const monday = addDays(today, -((weekdayOf(today) + 6) % 7) + offset * 7);
  const [hours, services] = await Promise.all([prisma.openingHours.findMany(), prisma.service.findMany({ orderBy: { sort: "asc" } })]);
  const openDays = [1, 2, 3, 4, 5, 6, 0].filter((d) => hours.some((h) => h.weekday === d && !h.closed));
  const days = openDays.map((d) => addDays(monday, (d + 6) % 7));
  const open = hours.filter((h) => !h.closed);
  const startHour = Math.floor(Math.min(...open.map((h) => parseHhmm(h.open))) / 60);
  const endHour = Math.ceil(Math.max(...open.map((h) => parseHhmm(h.close))) / 60);
  const from = zonedToUtc(monday, 0, tz);
  const to = zonedToUtc(addDays(monday, 7), 0, tz);
  const bookings = await prisma.booking.findMany({ where: { start: { gte: from, lt: to } }, orderBy: { start: "asc" } });
  const colorOf = (name: string) => COLORS[Math.max(0, services.findIndex((s) => s.name === name)) % COLORS.length];
  const confirmed = bookings.filter((b) => b.status === "Confirmed");
  const byDesk = confirmed.filter((b) => b.callId).length;
  const [, m1, d1] = monday.split("-").map(Number);
  const sat = addDays(monday, 5);
  const [, m2, d2] = sat.split("-").map(Number);
  const now = new Date();
  const nowLocal = toLocal(now, tz);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="label">The clinic&apos;s calendar</p>
          <h1 className="mt-1 text-2xl font-semibold">
            Bookings · {MONTHS[m1 - 1].slice(0, 3)} {d1} – {m1 === m2 ? "" : `${MONTHS[m2 - 1].slice(0, 3)} `}
            {d2}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {confirmed.length} booked this week, <span className="text-fuchsia-300">{byDesk} by the front desk</span>
          </p>
        </div>
        <div className="flex gap-2">
          <Link className="btn-outline" href={`/desk/bookings?week=${offset - 1}`}>← Previous</Link>
          {offset !== 0 && <Link className="btn-outline" href="/desk/bookings">This week</Link>}
          <Link className="btn-outline" href={`/desk/bookings?week=${offset + 1}`}>Next →</Link>
        </div>
      </div>

      <div className="card overflow-x-auto p-4">
        <div className="min-w-[820px]">
          <div className="grid" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` }}>
            <div />
            {days.map((d) => (
              <div key={d} className={`px-2 pb-3 text-center text-sm ${d === today ? "text-fuchsia-200" : "text-slate-300"}`}>
                <span className="font-medium">{WEEKDAYS[weekdayOf(d)].slice(0, 3)}</span> <span className={d === today ? "rounded-full bg-fuchsia-500/25 px-2 py-0.5" : "text-slate-500"}>{Number(d.slice(8))}</span>
              </div>
            ))}
          </div>
          <div className="relative grid" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))`, height: (endHour - startHour) * HOUR_PX }}>
            <div className="relative">
              {Array.from({ length: endHour - startHour }, (_, i) => (
                <span key={i} className="absolute right-2 -translate-y-1/2 text-[11px] text-slate-500" style={{ top: i * HOUR_PX }}>
                  {i === 0 ? "" : spokenTime((startHour + i) * 60)}
                </span>
              ))}
            </div>
            {days.map((d) => {
              const h = hours.find((x) => x.weekday === weekdayOf(d));
              const openMin = h && !h.closed ? parseHhmm(h.open) : 0;
              const closeMin = h && !h.closed ? parseHhmm(h.close) : 0;
              return (
                <div key={d} className="relative border-l border-white/5">
                  {Array.from({ length: endHour - startHour }, (_, i) => (
                    <div key={i} className="absolute left-0 right-0 border-t border-white/5" style={{ top: i * HOUR_PX }} />
                  ))}
                  {/* Closed part of the day. */}
                  <div className="absolute left-0 right-0 bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.025)_0_6px,transparent_6px_12px)]" style={{ top: (closeMin / 60 - startHour) * HOUR_PX, bottom: 0 }} />
                  {openMin / 60 > startHour && <div className="absolute left-0 right-0 top-0 bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.025)_0_6px,transparent_6px_12px)]" style={{ height: (openMin / 60 - startHour) * HOUR_PX }} />}
                  {d === today && nowLocal.minutes / 60 > startHour && nowLocal.minutes / 60 < endHour && (
                    <div className="absolute left-0 right-0 z-10 h-px bg-fuchsia-400 shadow-[0_0_8px] shadow-fuchsia-400" style={{ top: (nowLocal.minutes / 60 - startHour) * HOUR_PX }} />
                  )}
                  {bookings
                    .filter((b) => toLocal(b.start, tz).day === d)
                    .map((b) => {
                      const s = toLocal(b.start, tz).minutes;
                      const len = (b.end.getTime() - b.start.getTime()) / 60_000;
                      const cancelled = b.status === "Cancelled";
                      return (
                        <a
                          key={b.id}
                          href={`#b-${b.id}`}
                          className={`absolute left-1 right-1 flex flex-col justify-center overflow-hidden rounded-lg bg-gradient-to-br px-2 py-0.5 text-[11px] leading-tight ring-1 ring-inset transition hover:z-20 hover:brightness-125 ${cancelled ? "from-white/[0.03] to-white/[0.02] text-slate-500 line-through ring-white/10" : colorOf(b.serviceName)}`}
                          style={{ top: (s / 60 - startHour) * HOUR_PX + 1, height: (len / 60) * HOUR_PX - 2 }}
                          title={`${b.serviceName} · ${b.name} · ${b.ref}`}
                        >
                          {len >= 45 ? (
                            <>
                              <span className="block truncate font-semibold">
                                {spokenTime(s)} {b.serviceName}
                              </span>
                              <span className="block truncate opacity-80">
                                {b.name}
                                {b.callId ? " · ✦ desk" : ""}
                              </span>
                            </>
                          ) : (
                            <span className="block truncate">
                              <span className="font-semibold">{spokenTime(s)}</span> {b.serviceName.split(" ")[0]} · {b.name.split(" ")[0]}
                              {b.callId ? " ✦" : ""}
                            </span>
                          )}
                        </a>
                      );
                    })}
                </div>
              );
            })}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-4 text-xs text-slate-400">
          {services.map((s) => (
            <span key={s.id} className="flex items-center gap-1.5">
              <span className={`h-2.5 w-2.5 rounded-sm bg-gradient-to-br ring-1 ring-inset ${colorOf(s.name)}`} />
              {s.name}
            </span>
          ))}
          <span>✦ desk = booked by the front desk</span>
        </div>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead>
            <tr className="text-xs uppercase tracking-wider text-slate-400">
              <th className="px-5 py-3 font-medium">When</th>
              <th className="px-3 py-3 font-medium">Service</th>
              <th className="px-3 py-3 font-medium">Patient</th>
              <th className="px-3 py-3 font-medium">Reference</th>
              <th className="px-5 py-3 text-right font-medium" />
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {bookings.map((b) => {
              const l = toLocal(b.start, tz);
              return (
                <tr key={b.id} id={`b-${b.id}`} className="target:bg-fuchsia-500/10">
                  <td className="whitespace-nowrap px-5 py-3 text-slate-300">
                    {shortDay(l.day)}, {spokenTime(l.minutes)}
                  </td>
                  <td className="px-3 py-3">{b.serviceName}</td>
                  <td className="px-3 py-3">
                    {b.name} <span className="block text-xs text-slate-500">{formatPhone(b.phone)}</span>
                  </td>
                  <td className="px-3 py-3">
                    <span className="font-mono text-xs tracking-wider text-slate-300">{b.ref}</span>
                    {b.callId && (
                      <Link href={`/desk/calls/${b.callId}`} className="ml-2">
                        <Pill tone="fuchsia">by the desk</Pill>
                      </Link>
                    )}
                  </td>
                  <td className="px-5 py-3 text-right">
                    {b.status === "Cancelled" ? (
                      <Pill tone="rose">Cancelled</Pill>
                    ) : b.start > now ? (
                      <form action={cancelBooking}>
                        <input type="hidden" name="id" value={b.id} />
                        <button className="btn-outline py-1 text-xs hover:border-rose-400/50 hover:text-rose-200">Cancel</button>
                      </form>
                    ) : (
                      <span className="text-xs text-slate-500">Past</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!bookings.length && <p className="px-5 py-10 text-center text-slate-400">No bookings this week.</p>}
      </div>
    </div>
  );
}
