// Fills the database with the demo businesses and about three weeks of calls.
// `npm run db:seed` always starts fresh. With `--if-empty` (used when the app
// is deployed) it only seeds a database that has no businesses yet.
import { PrismaClient } from "@prisma/client";
import { seedDemo } from "../src/lib/desk/demoData";

const prisma = new PrismaClient();

async function main() {
  if (process.argv.includes("--if-empty") && (await prisma.business.count()) > 0) {
    console.log("The database already has data, so it was left as it is.");
    return;
  }
  const started = Date.now();
  const c = await seedDemo(prisma);
  console.log(`Seeded ${c.businesses} businesses, ${c.calls} calls, ${c.bookings} bookings, ${c.callbacks} call-backs, ${c.turns} turns in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
