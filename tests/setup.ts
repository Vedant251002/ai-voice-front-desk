// A fresh test database with the demo data: SQLite (test.db) by default, or
// Postgres when TEST_DATABASE_URL is a postgres:// address.
import { execSync } from "node:child_process";

export default function setup() {
  const url = process.env.TEST_DATABASE_URL || "file:./test.db";
  const env = { ...process.env, DATABASE_URL: url, DATABASE_URL_UNPOOLED: "" };
  const pg = /^postgres(ql)?:\/\//.test(url);
  // Generate the Prisma client for this database, then start from empty tables.
  execSync("node scripts/prepare-db.mjs generate", { env, stdio: "ignore" });
  execSync(`npx prisma db push --force-reset --skip-generate --schema ${pg ? "prisma/postgres/schema.prisma" : "prisma/schema.prisma"}`, { env, stdio: "ignore" });
  execSync("npx tsx prisma/seed.ts", { env, stdio: "ignore" });
}
