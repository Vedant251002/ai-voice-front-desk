// The public call screen: pick a business, then call its front desk.
import { Accent } from "@/components/Accent";
import { CallScreen } from "@/components/call/CallScreen";
import { prisma } from "@/lib/db";
import { currentBusiness } from "@/lib/current";
import { nextOpening } from "@/lib/desk/engine";
import { formatPhone } from "@/lib/desk/parse";
import { cardFields, profileFor } from "@/lib/desk/profiles";
import { loadContext } from "@/lib/desk/store";
import { spokenTime, toLocal, weekdayOf, WEEKDAYS } from "@/lib/desk/time";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: { b?: string } }) {
  const business = await currentBusiness(searchParams.b);
  if (!business) {
    return <p className="p-10 text-center text-slate-300">The front desk isn&apos;t set up yet. Run <code>npm run db:seed</code> to add the demo businesses.</p>;
  }
  const profile = profileFor(business.kind);
  const [ctx, all] = await Promise.all([loadContext({ business }), prisma.business.findMany({ orderBy: [{ sort: "asc" }, { id: "asc" }] })]);
  const now = new Date();
  const open = nextOpening(ctx);
  const local = toLocal(now, ctx.tz);
  const todayHours = ctx.hours[weekdayOf(local.day)];
  const openLabel =
    !open && todayHours
      ? { open: true, text: `Open now · until ${spokenTime(todayHours.close)}` }
      : { open: false, text: `Closed now${open ? ` · opens ${open.day === local.day ? "" : `${WEEKDAYS[weekdayOf(open.day)].slice(0, 3)} `}${spokenTime(open.time)}` : ""} · the desk still answers` };
  // A real upcoming booking to try "move" and "cancel" with.
  const demo = await prisma.booking.findFirst({ where: { businessId: business.id, status: "Confirmed", start: { gt: new Date(now.getTime() + 48 * 3_600_000) } }, orderBy: { start: "asc" } });
  const businesses = all.map((b) => {
    const p = profileFor(b.kind);
    return { slug: b.slug, kind: p.kind, examples: p.examples, icon: p.icon, name: b.name, accent: p.accent };
  });
  return (
    <>
      <Accent colors={profile.accent} />
      <CallScreen
        key={business.slug}
        business={{ slug: business.slug, name: business.name, kind: profile.kind }}
        businesses={businesses}
        fields={cardFields(profile.rules)}
        chips={profile.chips.map((c) => c.replace("{ref}", demo?.ref ?? "my booking"))}
        can={profile.can}
        topics={profile.rules.words.topics.replace(/…$/, " and more.")}
        openLabel={openLabel}
        demo={demo ? { ref: demo.ref, phone: formatPhone(demo.phone) } : null}
      />
    </>
  );
}
