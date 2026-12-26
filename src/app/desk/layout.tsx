import Link from "next/link";
import { Icon } from "@/components/Icons";
import { Nav } from "@/components/Nav";
import { prisma } from "@/lib/db";
import { closeStaleCalls } from "@/lib/desk/store";

export const dynamic = "force-dynamic";

export default async function DeskLayout({ children }: { children: React.ReactNode }) {
  await closeStaleCalls();
  const [business, waiting] = await Promise.all([prisma.business.findFirst(), prisma.callback.count({ where: { status: "Waiting" } })]);
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <div className="shrink-0 border-b border-white/10 bg-white/[0.03] md:w-60 md:border-b-0 md:border-r">
        <aside className="flex flex-col gap-4 px-4 py-4 md:sticky md:top-0 md:h-screen md:py-6">
          <div className="flex items-center gap-3 px-2 md:mb-4">
            <div className="logo-glow flex h-10 w-10 items-center justify-center rounded-xl">
              <Icon name="mic" className="h-5 w-5" />
            </div>
            <div>
              <p className="font-semibold leading-tight">Voice Front Desk</p>
              <p className="text-xs text-slate-400">{business?.name ?? "Your business"}</p>
            </div>
          </div>
          <Nav waiting={waiting} />
          <div className="mt-auto hidden md:block">
            <Link href="/" className="btn-primary w-full">
              <Icon name="phone" /> Open the call screen
            </Link>
            <p className="mt-3 px-1 text-xs text-slate-500">{process.env.DASHBOARD_PASSWORD ? "Protected by your dashboard password." : "Demo mode: set DASHBOARD_PASSWORD to protect these pages."}</p>
          </div>
        </aside>
      </div>
      <main className="flex-1 overflow-x-hidden">
        <div className="mx-auto max-w-6xl px-4 py-6 md:px-8 md:py-8">{children}</div>
      </main>
    </div>
  );
}
