// The public call screen.
import { CallScreen } from "@/components/call/CallScreen";
import { prisma } from "@/lib/db";
import { nextOpening } from "@/lib/desk/engine";
import { formatPhone } from "@/lib/desk/parse";
import { loadContext } from "@/lib/desk/store";
import { spokenTime, toLocal, weekdayOf, WEEKDAYS } from "@/lib/desk/time";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [business, ctx] = await Promise.all([prisma.business.findFirst(), loadContext()]);
  const now = new Date();
  const open = nextOpening(ctx);
  const local = toLocal(now, ctx.tz);
  const todayHours = ctx.hours[weekdayOf(local.day)];
  const openLabel = !open
    ? { open: true, text: `Open now · until ${spokenTime(todayHours!.close)}` }
    : { open: false, text: `Clinic closed · opens ${open.day === local.day ? "" : `${WEEKDAYS[weekdayOf(open.day)].slice(0, 3)} `}${spokenTime(open.time)} · the desk still answers` };
  // A real upcoming booking to try "move" and "cancel" with.
  const demo = await prisma.booking.findFirst({ where: { status: "Confirmed", start: { gt: new Date(now.getTime() + 48 * 3_600_000) } }, orderBy: { start: "asc" } });
  return <CallScreen business={business?.name ?? "Front desk"} openLabel={openLabel} demo={demo ? { ref: demo.ref, phone: formatPhone(demo.phone) } : null} />;
}
