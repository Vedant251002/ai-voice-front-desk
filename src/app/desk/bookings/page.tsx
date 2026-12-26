// The week's calendar, drawn the way the business fills up: appointments on a
// time grid (with a lane per stylist for a salon), seats taken per time slot
// for a restaurant, and visits per arrival window for a home repair service.
import Link from "next/link";
import { cancelBooking } from "../actions";
import { Notice } from "@/components/Notice";
import { Pill } from "@/components/Pill";
import { prisma } from "@/lib/db";
import { currentBusiness } from "@/lib/current";
import { formatPhone } from "@/lib/desk/parse";
import { profileFor } from "@/lib/desk/profiles";
import { addDays, appTimeZone, MONTHS, parseHhmm, shortDay, spokenTime, toLocal, weekdayOf, WEEKDAYS, zonedToUtc } from "@/lib/desk/time";
import type { Rules } from "@/lib/desk/types";
import { bookingTitle, detailsOf, timeText } from "@/lib/desk/wording";

export const dynamic = "force-dynamic";

const HOUR_PX = 64;
const COLORS = [
  "from-fuchsia-500/35 to-violet-500/25 ring-fuchsia-400/40 text-fuchsia-50",
  "from-cyan-500/35 to-sky-500/20 ring-cyan-400/40 text-cyan-50",
  "from-violet-500/35 to-indigo-500/25 ring-violet-400/40 text-violet-50",
  "from-emerald-500/30 to-teal-500/20 ring-emerald-400/40 text-emerald-50",
  "from-amber-500/30 to-orange-500/20 ring-amber-400/40 text-amber-50",
  "from-rose-500/30 to-pink-500/20 ring-rose-400/40 text-rose-50",
];

type B = Awaited<ReturnType<typeof prisma.booking.findMany>>[number];
type Hours = { weekday: number; open: string; close: string; closed: boolean }[];

function closedBand(h: Hours[number] | undefined, startHour: number) {
  const openMin = h && !h.closed ? parseHhmm(h.open) : 0;
  const closeMin = h && !h.closed ? parseHhmm(h.close) : 0;
  return (
    <>
      <div className="absolute left-0 right-0 bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.025)_0_6px,transparent_6px_12px)]" style={{ top: (closeMin / 60 - startHour) * HOUR_PX, bottom: 0 }} />
      {openMin / 60 > startHour && <div className="absolute left-0 right-0 top-0 bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.025)_0_6px,transparent_6px_12px)]" style={{ height: (openMin / 60 - startHour) * HOUR_PX }} />}
    </>
  );
}

function DayHead({ d, today }: { d: string; today: string }) {
  return (
    <>
      <span className="font-medium">{WEEKDAYS[weekdayOf(d)].slice(0, 3)}</span> <span className={d === today ? "rounded-full bg-fuchsia-500/25 px-2 py-0.5" : "text-slate-500"}>{Number(d.slice(8))}</span>
    </>
  );
}

/** Appointments on a time grid; a salon gets a lane for each stylist. */
function TimeGrid({ days, hours, bookings, rules, tz, today, colorOf }: { days: string[]; hours: Hours; bookings: B[]; rules: Rules; tz: string; today: string; colorOf: (b: B) => string }) {
  const open = hours.filter((h) => !h.closed);
  const startHour = Math.floor(Math.min(...open.map((h) => parseHhmm(h.open))) / 60);
  const endHour = Math.ceil(Math.max(...open.map((h) => parseHhmm(h.close))) / 60);
  const lanes = rules.scheduling.type === "staff" ? (rules.choices.find((c) => c.key === "stylist")?.options.map((o) => o.value) ?? []) : [];
  const nowLocal = toLocal(new Date(), tz);
  return (
    <div className="min-w-[820px]">
      <div className="grid" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` }}>
        <div />
        {days.map((d) => (
          <div key={d} className={`px-2 pb-3 text-center text-sm ${d === today ? "text-fuchsia-200" : "text-slate-300"}`}>
            <DayHead d={d} today={today} />
            {lanes.length > 0 && (
              <div className="mt-1 flex text-[10px] text-slate-500">
                {lanes.map((l) => (
                  <span key={l} className="flex-1 truncate">
                    {l}
                  </span>
                ))}
              </div>
            )}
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
        {days.map((d) => (
          <div key={d} className="relative border-l border-white/5">
            {Array.from({ length: endHour - startHour }, (_, i) => (
              <div key={i} className="absolute left-0 right-0 border-t border-white/5" style={{ top: i * HOUR_PX }} />
            ))}
            {lanes.slice(1).map((l, i) => (
              <div key={l} className="absolute bottom-0 top-0 border-l border-dashed border-white/[0.06]" style={{ left: `${((i + 1) / lanes.length) * 100}%` }} />
            ))}
            {closedBand(
              hours.find((x) => x.weekday === weekdayOf(d)),
              startHour,
            )}
            {d === today && nowLocal.minutes / 60 > startHour && nowLocal.minutes / 60 < endHour && (
              <div className="absolute left-0 right-0 z-10 h-px bg-fuchsia-400 shadow-[0_0_8px] shadow-fuchsia-400" style={{ top: (nowLocal.minutes / 60 - startHour) * HOUR_PX }} />
            )}
            {bookings
              .filter((b) => toLocal(b.start, tz).day === d)
              .map((b) => {
                const s = toLocal(b.start, tz).minutes;
                const len = (b.end.getTime() - b.start.getTime()) / 60_000;
                const cancelled = b.status === "Cancelled";
                const lane = lanes.length ? Math.max(0, lanes.indexOf(detailsOf(b).stylist ?? "")) : 0;
                const width = lanes.length ? 100 / lanes.length : 100;
                const narrow = lanes.length > 1;
                const at = narrow ? spokenTime(s).replace(/ (AM|PM)$/, "") : spokenTime(s);
                return (
                  <a
                    key={b.id}
                    href={`#b-${b.id}`}
                    className={`absolute flex flex-col justify-center overflow-hidden rounded-lg bg-gradient-to-br px-1.5 py-0.5 text-[11px] leading-tight ring-1 ring-inset transition hover:z-20 hover:brightness-125 ${cancelled ? "from-white/[0.03] to-white/[0.02] text-slate-500 line-through ring-white/10" : colorOf(b)}`}
                    style={{ top: (s / 60 - startHour) * HOUR_PX + 1, height: (len / 60) * HOUR_PX - 2, left: `calc(${lane * width}% + 2px)`, width: `calc(${width}% - 4px)` }}
                    title={`${bookingTitle(b, rules)} · ${b.name} · ${b.ref}`}
                  >
                    {len >= 45 ? (
                      <>
                        <span className="block truncate font-semibold">
                          {at}
                          {narrow ? "" : ` ${b.serviceName}`}
                        </span>
                        <span className="block truncate opacity-80">{narrow ? b.serviceName : `${b.name}${b.callId ? " · ✦ desk" : ""}`}</span>
                        {narrow && <span className="block truncate opacity-70">{b.name.split(" ")[0]}{b.callId ? " ✦" : ""}</span>}
                      </>
                    ) : (
                      <span className="block truncate">
                        <span className="font-semibold">{at}</span> {b.serviceName.split(" ")[0]}
                        {narrow ? "" : ` · ${b.name.split(" ")[0]}`}
                        {b.callId ? " ✦" : ""}
                      </span>
                    )}
                  </a>
                );
              })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A restaurant: how many seats are taken at each half hour, out of the room's covers. */
function CoversGrid({ days, hours, bookings, max, tz, today }: { days: string[]; hours: Hours; bookings: B[]; max: number; tz: string; today: string }) {
  const open = hours.filter((h) => !h.closed);
  const from = Math.min(...open.map((h) => parseHhmm(h.open)));
  const to = Math.max(...open.map((h) => parseHhmm(h.close)));
  const slots: number[] = [];
  for (let t = from; t < to; t += 30) slots.push(t);
  const live = bookings.filter((b) => b.status === "Confirmed");
  return (
    <div className="min-w-[820px]">
      <div className="grid gap-1" style={{ gridTemplateColumns: `64px repeat(${days.length}, minmax(0, 1fr))` }}>
        <div />
        {days.map((d) => (
          <div key={d} className={`pb-2 text-center text-sm ${d === today ? "text-fuchsia-200" : "text-slate-300"}`}>
            <DayHead d={d} today={today} />
          </div>
        ))}
        {slots.map((t) => (
          <div key={t} className="contents">
            <div className="pr-2 text-right text-[11px] leading-7 text-slate-500">{t % 60 === 0 ? spokenTime(t) : ""}</div>
            {days.map((d) => {
              const h = hours.find((x) => x.weekday === weekdayOf(d));
              const isOpen = h && !h.closed && t >= parseHhmm(h.open) && t < parseHhmm(h.close);
              if (!isOpen) return <div key={d} className="h-7 rounded bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.025)_0_6px,transparent_6px_12px)]" />;
              const start = zonedToUtc(d, t, tz);
              const end = new Date(start.getTime() + 30 * 60_000);
              const seated = live.filter((b) => b.start < end && b.end > start).reduce((n, b) => n + (b.partySize ?? 2), 0);
              const arriving = live.filter((b) => b.start.getTime() === start.getTime());
              const frac = Math.min(1, seated / max);
              const full = seated >= max - 1;
              return (
                <div
                  key={d}
                  className={`relative flex h-7 items-center justify-between overflow-hidden rounded px-1.5 text-[11px] ring-1 ring-inset ${full ? "ring-rose-400/50" : "ring-white/5"}`}
                  title={`${spokenTime(t)}: ${seated} of ${max} seats taken${arriving.length ? `, ${arriving.length} table${arriving.length === 1 ? "" : "s"} arriving` : ""}`}
                >
                  <div className={`absolute inset-y-0 left-0 ${full ? "bg-rose-500/35" : frac > 0.7 ? "bg-amber-500/30" : "bg-emerald-500/20"}`} style={{ width: `${frac * 100}%` }} />
                  <span className={`relative tabular-nums ${seated ? "text-slate-100" : "text-slate-600"}`}>
                    {seated}
                    <span className="text-slate-500">/{max}</span>
                  </span>
                  {arriving.length > 0 && <span className="relative text-slate-300">+{arriving.reduce((n, b) => n + (b.partySize ?? 2), 0)}</span>}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-4 text-xs text-slate-400">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/40" />Seats taken, out of {max}</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-amber-500/50" />Filling up</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-rose-500/60" />Full: the desk offers other times</span>
        <span>+4 = guests arriving at that time</span>
      </div>
    </div>
  );
}

/** Home visits: each arrival window and the visits booked in it. */
function WindowGrid({ days, hours, bookings, rules, tz, today }: { days: string[]; hours: Hours; bookings: B[]; rules: Rules; tz: string; today: string }) {
  const s = rules.scheduling;
  if (s.type !== "windows") return null;
  return (
    <div className="min-w-[820px]">
      <div className="grid gap-2" style={{ gridTemplateColumns: `92px repeat(${days.length}, minmax(0, 1fr))` }}>
        <div />
        {days.map((d) => (
          <div key={d} className={`text-center text-sm ${d === today ? "text-fuchsia-200" : "text-slate-300"}`}>
            <DayHead d={d} today={today} />
          </div>
        ))}
        {s.windows.map((w) => (
          <div key={w.from} className="contents">
            <div className="pt-2 text-right text-xs text-slate-400">
              {spokenTime(w.from)}
              <br />
              to {spokenTime(w.to)}
            </div>
            {days.map((d) => {
              const h = hours.find((x) => x.weekday === weekdayOf(d));
              const isOpen = h && !h.closed && w.from >= parseHhmm(h.open) && w.to <= parseHhmm(h.close);
              if (!isOpen) return <div key={d} className="min-h-[150px] rounded-xl bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.025)_0_6px,transparent_6px_12px)]" />;
              const visits = bookings.filter((b) => toLocal(b.start, tz).day === d && toLocal(b.start, tz).minutes === w.from);
              const live = visits.filter((b) => b.status === "Confirmed").length;
              return (
                <div key={d} className={`min-h-[150px] rounded-xl p-2 ring-1 ring-inset ${live >= s.perWindow ? "bg-rose-500/[0.06] ring-rose-400/30" : "bg-white/[0.02] ring-white/5"}`}>
                  <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      {Math.min(live, s.perWindow)} of {s.perWindow} visits
                      {live > s.perWindow ? " + emergency" : ""}
                    </span>
                    <span className="flex gap-0.5">
                      {Array.from({ length: s.perWindow }, (_, i) => (
                        <span key={i} className={`h-1.5 w-3 rounded-full ${i < live ? "bg-sky-400" : "bg-white/10"}`} />
                      ))}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {visits.map((b) => {
                      const det = detailsOf(b);
                      const cancelled = b.status === "Cancelled";
                      return (
                        <a key={b.id} href={`#b-${b.id}`} title={`${bookingTitle(b, rules)} · ${b.name} · ${b.ref}`} className={`block rounded-lg px-2 py-1 text-[11px] leading-tight ring-1 ring-inset ${cancelled ? "text-slate-500 line-through ring-white/10" : det.priority ? "bg-rose-500/20 text-rose-50 ring-rose-400/40" : "bg-sky-500/15 text-sky-50 ring-sky-400/30"}`}>
                          <span className="block truncate font-semibold">
                            {det.priority ? "⚡ " : ""}
                            {b.serviceName}
                            {b.callId ? " ✦" : ""}
                          </span>
                          <span className="block truncate opacity-80">{det.address ?? b.name}</span>
                        </a>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-4 text-xs text-slate-400">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-sky-500/40" />Visit</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-rose-500/50" />⚡ Emergency call-out</span>
        <span>✦ = booked by the front desk</span>
      </div>
    </div>
  );
}

export default async function Bookings({ searchParams }: { searchParams: { week?: string; b?: string; error?: string } }) {
  const tz = appTimeZone();
  const business = await currentBusiness(searchParams.b);
  const businessId = business?.id ?? -1;
  const profile = profileFor(business?.kind);
  const rules = profile.rules;
  const offset = Math.max(-8, Math.min(8, Number(searchParams.week) || 0));
  const today = toLocal(new Date(), tz).day;
  const monday = addDays(today, -((weekdayOf(today) + 6) % 7) + offset * 7);
  const [hours, services] = await Promise.all([prisma.openingHours.findMany({ where: { businessId } }), prisma.service.findMany({ where: { businessId }, orderBy: { sort: "asc" } })]);
  const openDays = [1, 2, 3, 4, 5, 6, 0].filter((d) => hours.some((h) => h.weekday === d && !h.closed));
  const days = openDays.map((d) => addDays(monday, (d + 6) % 7));
  const from = zonedToUtc(monday, 0, tz);
  const to = zonedToUtc(addDays(monday, 7), 0, tz);
  const bookings = await prisma.booking.findMany({ where: { businessId, start: { gte: from, lt: to } }, orderBy: { start: "asc" } });
  const colorOf = (b: B) => COLORS[Math.max(0, services.findIndex((s) => s.name === b.serviceName)) % COLORS.length];
  const confirmed = bookings.filter((b) => b.status === "Confirmed");
  const byDesk = confirmed.filter((b) => b.callId).length;
  const guests = confirmed.reduce((n, b) => n + (b.partySize ?? 0), 0);
  const [, m1, d1] = monday.split("-").map(Number);
  const sun = addDays(monday, 6);
  const [, m2, d2] = sun.split("-").map(Number);
  const now = new Date();
  // The list: what's coming up first, then what's past, at most 50 rows.
  const LIST_MAX = 50;
  const listed = [...bookings.filter((b) => b.start >= now), ...bookings.filter((b) => b.start < now).reverse()].slice(0, LIST_MAX);
  const s = rules.scheduling;
  const noun = rules.words.booking;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="label">{business?.name} · calendar</p>
          <h1 className="mt-1 text-2xl font-semibold">
            {s.type === "covers" ? "Reservations" : s.type === "windows" ? "Visits" : "Bookings"} · {MONTHS[m1 - 1].slice(0, 3)} {d1} – {m1 === m2 ? "" : `${MONTHS[m2 - 1].slice(0, 3)} `}
            {d2}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {confirmed.length} {noun}s this week{s.type === "covers" ? ` (${guests} guests)` : ""}, <span className="text-fuchsia-300">{byDesk} by the front desk</span>
          </p>
        </div>
        <div className="flex gap-2">
          <Link className="btn-outline" href={`/desk/bookings?week=${offset - 1}`}>
            ← Previous
          </Link>
          {offset !== 0 && (
            <Link className="btn-outline" href="/desk/bookings">
              This week
            </Link>
          )}
          <Link className="btn-outline" href={`/desk/bookings?week=${offset + 1}`}>
            Next →
          </Link>
        </div>
      </div>
      <Notice error={searchParams.error} />

      <div className="card overflow-x-auto p-4">
        {s.type === "covers" ? (
          <CoversGrid days={days} hours={hours} bookings={bookings} max={s.maxCovers} tz={tz} today={today} />
        ) : s.type === "windows" ? (
          <WindowGrid days={days} hours={hours} bookings={bookings} rules={rules} tz={tz} today={today} />
        ) : (
          <>
            <TimeGrid days={days} hours={hours} bookings={bookings} rules={rules} tz={tz} today={today} colorOf={colorOf} />
            <div className="mt-4 flex flex-wrap gap-4 text-xs text-slate-400">
              {services.map((sv, i) => (
                <span key={sv.id} className="flex items-center gap-1.5">
                  <span className={`h-2.5 w-2.5 rounded-sm bg-gradient-to-br ring-1 ring-inset ${COLORS[i % COLORS.length]}`} />
                  {sv.name}
                </span>
              ))}
              <span>✦ desk = booked by the front desk</span>
            </div>
          </>
        )}
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead>
            <tr className="text-xs uppercase tracking-wider text-slate-400">
              <th className="px-5 py-3 font-medium">When</th>
              <th className="px-3 py-3 font-medium">{s.type === "covers" ? "Table" : s.type === "windows" ? "Job" : "Booking"}</th>
              <th className="px-3 py-3 font-medium">{rules.words.customer}</th>
              <th className="px-3 py-3 font-medium">Reference</th>
              <th className="px-5 py-3 text-right font-medium" />
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {listed.map((b) => {
              const l = toLocal(b.start, tz);
              const det = detailsOf(b);
              return (
                <tr key={b.id} id={`b-${b.id}`} className="target:bg-fuchsia-500/10">
                  <td className="whitespace-nowrap px-5 py-3 text-slate-300">
                    {shortDay(l.day)}, {timeText(l.minutes, rules)}
                  </td>
                  <td className="px-3 py-3">
                    {bookingTitle(b, rules)}
                    {det.address && <span className="block text-xs text-slate-500">{det.address}</span>}
                  </td>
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
                        <input type="hidden" name="b" value={business?.slug} />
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
        {bookings.length > LIST_MAX && (
          <p className="px-5 py-3 text-xs text-slate-500">
            Showing the next {LIST_MAX} of {bookings.length} {noun}s this week, upcoming first. The calendar above shows them all.
          </p>
        )}
      </div>
    </div>
  );
}
