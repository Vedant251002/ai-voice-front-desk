import Link from "next/link";
import { setCallbackStatus } from "../actions";
import { ago, CALLBACK_TONE, Pill } from "@/components/Pill";
import { Notice } from "@/components/Notice";
import { prisma } from "@/lib/db";
import { currentBusiness } from "@/lib/current";

export const dynamic = "force-dynamic";
const STATUSES = ["Waiting", "Called", "Done"] as const;

export default async function Callbacks({ searchParams }: { searchParams: { status?: string; b?: string; error?: string } }) {
  const status = STATUSES.includes(searchParams.status as (typeof STATUSES)[number]) ? searchParams.status : undefined;
  const business = await currentBusiness(searchParams.b);
  const businessId = business?.id ?? -1;
  const [items, counts] = await Promise.all([
    prisma.callback.findMany({ where: status ? { businessId, status } : { businessId }, orderBy: [{ createdAt: "desc" }] }),
    prisma.callback.groupBy({ by: ["status"], where: { businessId }, _count: true }),
  ]);
  const order = (s: string) => STATUSES.indexOf(s as (typeof STATUSES)[number]);
  items.sort((a, b) => order(a.status) - order(b.status) || b.createdAt.getTime() - a.createdAt.getTime());
  const now = new Date();
  return (
    <div className="space-y-5">
      <div>
        <p className="label">Messages the desk took</p>
        <h1 className="mt-1 text-2xl font-semibold">Call-backs</h1>
      </div>
      <Notice error={searchParams.error} />
      <div className="flex flex-wrap gap-2">
        <Link href="/desk/callbacks" className={`rounded-full px-3 py-1 text-sm ring-1 ring-inset ${!status ? "bg-fuchsia-500/15 text-fuchsia-200 ring-fuchsia-400/30" : "text-slate-300 ring-white/10 hover:bg-white/[0.05]"}`}>
          All
        </Link>
        {STATUSES.map((s) => (
          <Link key={s} href={`/desk/callbacks?status=${s}`} className={`rounded-full px-3 py-1 text-sm ring-1 ring-inset ${status === s ? "bg-fuchsia-500/15 text-fuchsia-200 ring-fuchsia-400/30" : "text-slate-300 ring-white/10 hover:bg-white/[0.05]"}`}>
            {s} <span className="text-slate-500">{counts.find((c) => c.status === s)?._count ?? 0}</span>
          </Link>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {items.map((c) => (
          <div key={c.id} className={`card p-5 ${c.status === "Waiting" ? "shadow-[0_0_40px_-18px] shadow-amber-400/60" : ""}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-lg font-semibold">{c.name}</p>
                <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="text-sm text-cyan-300 hover:text-cyan-200">
                  {c.phone}
                </a>
              </div>
              <Pill tone={CALLBACK_TONE[c.status] ?? "slate"}>{c.status}</Pill>
            </div>
            <p className="mt-3 text-slate-200">“{c.reason}”</p>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                {ago(c.createdAt, now)}
                {c.callId && (
                  <>
                    {" · "}
                    <Link href={`/desk/calls/${c.callId}`} className="text-fuchsia-300 hover:text-fuchsia-200">
                      See the call
                    </Link>
                  </>
                )}
              </span>
              <form action={setCallbackStatus} className="flex gap-2">
                <input type="hidden" name="id" value={c.id} />
                <input type="hidden" name="b" value={business?.slug} />
                <select name="status" defaultValue={c.status} className="input w-auto py-1.5" aria-label="Status">
                  {STATUSES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <button className="btn-outline py-1.5">Save</button>
              </form>
            </div>
          </div>
        ))}
      </div>
      {!items.length && <div className="card p-10 text-center text-slate-400">No call-backs here.</div>}
    </div>
  );
}
