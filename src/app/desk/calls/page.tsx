import Link from "next/link";
import { duration, OutcomePill } from "@/components/Pill";
import { prisma } from "@/lib/db";
import { currentBusiness } from "@/lib/current";
import { OUTCOMES } from "@/lib/desk/summary";
import { addDays, appTimeZone, shortDay, spokenTime, toLocal } from "@/lib/desk/time";

export const dynamic = "force-dynamic";
const PER_PAGE = 25;

export default async function Calls({ searchParams }: { searchParams: { outcome?: string; page?: string; b?: string } }) {
  const tz = appTimeZone();
  const business = await currentBusiness(searchParams.b);
  const businessId = business?.id ?? -1;
  const outcome = OUTCOMES.includes(searchParams.outcome as (typeof OUTCOMES)[number]) ? searchParams.outcome : undefined;
  const page = Math.max(1, Number(searchParams.page) || 1);
  const where = outcome ? { businessId, outcome } : { businessId };
  const [calls, total, counts] = await Promise.all([
    prisma.call.findMany({ where, orderBy: { startedAt: "desc" }, skip: (page - 1) * PER_PAGE, take: PER_PAGE, include: { _count: { select: { turns: true } } } }),
    prisma.call.count({ where }),
    prisma.call.groupBy({ by: ["outcome"], where: { businessId }, _count: true }),
  ]);
  const today = toLocal(new Date(), tz).day;
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const href = (o?: string, p = 1) => `/desk/calls?${new URLSearchParams({ ...(o ? { outcome: o } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;

  return (
    <div className="space-y-5">
      <div>
        <p className="label">Every call the desk took for {business?.name}</p>
        <h1 className="mt-1 text-2xl font-semibold">Calls</h1>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href={href()} className={`rounded-full px-3 py-1 text-sm ring-1 ring-inset ${!outcome ? "bg-fuchsia-500/15 text-fuchsia-200 ring-fuchsia-400/30" : "text-slate-300 ring-white/10 hover:bg-white/[0.05]"}`}>
          All <span className="text-slate-500">{counts.reduce((a, c) => a + c._count, 0)}</span>
        </Link>
        {OUTCOMES.map((o) => (
          <Link key={o} href={href(o)} className={`rounded-full px-3 py-1 text-sm ring-1 ring-inset ${outcome === o ? "bg-fuchsia-500/15 text-fuchsia-200 ring-fuchsia-400/30" : "text-slate-300 ring-white/10 hover:bg-white/[0.05]"}`}>
            {o} <span className="text-slate-500">{counts.find((c) => c.outcome === o)?._count ?? 0}</span>
          </Link>
        ))}
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead>
            <tr className="text-xs uppercase tracking-wider text-slate-400">
              <th className="px-5 py-3 font-medium">When</th>
              <th className="px-3 py-3 font-medium">Caller</th>
              <th className="px-3 py-3 font-medium">Outcome</th>
              <th className="px-3 py-3 font-medium">Summary</th>
              <th className="px-5 py-3 text-right font-medium">Length</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {calls.map((c) => {
              const l = toLocal(c.startedAt, tz);
              return (
                <tr key={c.id} className="transition hover:bg-white/[0.03]">
                  <td className="whitespace-nowrap px-5 py-3 text-slate-400">
                    <Link href={`/desk/calls/${c.id}`} className="block">
                      {l.day === today ? "Today" : l.day === addDays(today, -1) ? "Yesterday" : shortDay(l.day)}, {spokenTime(l.minutes)}
                      {c.afterHours && <span className="ml-2 rounded bg-cyan-500/10 px-1.5 py-0.5 text-[10px] text-cyan-300">after hours</span>}
                    </Link>
                  </td>
                  <td className="px-3 py-3">
                    <Link href={`/desk/calls/${c.id}`} className="block">
                      <span className="text-slate-100">{c.callerName ?? "Unknown caller"}</span>
                      <span className="block text-xs text-slate-500">{c.channel === "phone" ? "☎ Phone" : "◉ Website"}{c.callerPhone ? ` · ${c.callerPhone}` : ""}</span>
                    </Link>
                  </td>
                  <td className="px-3 py-3"><OutcomePill outcome={c.outcome} /></td>
                  <td className="max-w-md px-3 py-3 text-slate-300">
                    <Link href={`/desk/calls/${c.id}`} className="line-clamp-2 hover:text-white">{c.summary ?? "Call in progress…"}</Link>
                  </td>
                  <td className="whitespace-nowrap px-5 py-3 text-right tabular-nums text-slate-400">{duration(c.startedAt, c.endedAt)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!calls.length && <p className="px-5 py-10 text-center text-slate-400">No calls yet.</p>}
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-between text-sm text-slate-400">
          <span>
            Page {page} of {pages}
          </span>
          <div className="flex gap-2">
            {page > 1 && <Link className="btn-outline" href={href(outcome, page - 1)}>← Newer</Link>}
            {page < pages && <Link className="btn-outline" href={href(outcome, page + 1)}>Older →</Link>}
          </div>
        </div>
      )}
    </div>
  );
}
