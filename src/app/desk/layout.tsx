import Link from "next/link";
import { Accent } from "@/components/Accent";
import { BusinessSwitcher } from "@/components/BusinessSwitcher";
import { Icon } from "@/components/Icons";
import { Nav } from "@/components/Nav";
import { prisma } from "@/lib/db";
import { currentBusiness } from "@/lib/current";
import { isDemo } from "@/lib/demo";
import { profileFor } from "@/lib/desk/profiles";
import { closeStaleCalls } from "@/lib/desk/store";

export const dynamic = "force-dynamic";

export default async function DeskLayout({ children }: { children: React.ReactNode }) {
  await closeStaleCalls();
  const business = await currentBusiness();
  const [all, waiting] = await Promise.all([
    prisma.business.findMany({ orderBy: [{ sort: "asc" }, { id: "asc" }] }),
    business ? prisma.callback.count({ where: { businessId: business.id, status: "Waiting" } }) : 0,
  ]);
  const profile = profileFor(business?.kind);
  const demo = isDemo();
  return (
    <div className="flex min-h-screen flex-col">
      <Accent colors={profile.accent} />
      {demo && (
        <div role="note" className="border-b border-amber-400/20 bg-amber-400/[0.08] px-4 py-1.5 text-center text-xs text-amber-200">
          Public demo · changes are switched off · data resets daily
        </div>
      )}
      <div className="flex flex-1 flex-col md:flex-row">
        <div className="shrink-0 border-b border-white/10 bg-white/[0.03] md:w-64 md:border-b-0 md:border-r">
          <aside className="flex flex-col gap-4 px-4 py-4 md:sticky md:top-0 md:h-screen md:overflow-y-auto md:py-6">
            <div className="flex items-center gap-3 px-2 md:mb-1">
              <div className="logo-glow flex h-10 w-10 items-center justify-center rounded-xl">
                <Icon name="mic" className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="font-semibold leading-tight">Voice Front Desk</p>
                <p className="truncate text-xs text-slate-400">{business?.name ?? "Your business"}</p>
              </div>
            </div>
            <BusinessSwitcher items={all.map((b) => ({ slug: b.slug, kind: profileFor(b.kind).kind, name: b.name, icon: profileFor(b.kind).icon, accent: profileFor(b.kind).accent }))} current={business?.slug ?? ""} />
            <div className="border-t border-white/5 pt-3">
              <Nav waiting={waiting} />
            </div>
            <div className="mt-auto hidden md:block">
              <Link href={`/?b=${business?.slug ?? ""}`} className="btn-primary w-full">
                <Icon name="phone" /> Call this business
              </Link>
              <p className="mt-3 px-1 text-xs text-slate-500">
                {process.env.DASHBOARD_PASSWORD ? "Protected by your dashboard password." : demo ? "Public demo: anyone can look, nobody can change anything." : "Open demo: set DASHBOARD_PASSWORD to protect these pages."}
              </p>
            </div>
          </aside>
        </div>
        <main className="min-w-0 flex-1 overflow-x-hidden">
          <div className="mx-auto max-w-6xl px-4 py-6 md:px-8 md:py-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
