#!/usr/bin/env node
// Picks the database for this run from DATABASE_URL.
// - A file: address (the default) uses SQLite and prisma/schema.prisma.
// - A postgres:// or postgresql:// address writes prisma/postgres/schema.prisma
//   (the same models with the Postgres provider) and uses that. When
//   DATABASE_URL_UNPOOLED is set (Neon sets it beside a pooled DATABASE_URL),
//   schema changes go through that direct connection.
//
// Usage: node scripts/prepare-db.mjs [generate | push | seed-if-empty | vercel-build]
//   generate       write the schema if needed and generate the Prisma client
//   push           generate, then create or update the tables (keeps data where it can)
//   seed-if-empty  seed the demo data only when there are no businesses yet
//   vercel-build   generate, push, seed-if-empty, then `next build` (Vercel runs this)
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// Read .env for local runs, without overriding variables already set.
const envFile = join(root, ".env");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const url = process.env.DATABASE_URL ?? "";
export const isPostgres = /^postgres(ql)?:\/\//.test(url);
const base = join(root, "prisma", "schema.prisma");
const pgSchema = join(root, "prisma", "postgres", "schema.prisma");

function writePostgresSchema() {
  let s = readFileSync(base, "utf8").replace(/^\/\/ Local development[\s\S]*?\n(?=generator)/m, "");
  s = s.replace('provider = "sqlite"', 'provider = "postgresql"');
  if (process.env.DATABASE_URL_UNPOOLED) s = s.replace('url      = env("DATABASE_URL")', 'url       = env("DATABASE_URL")\n  directUrl = env("DATABASE_URL_UNPOOLED")');
  s = `// Written by scripts/prepare-db.mjs from prisma/schema.prisma. Don't edit by hand.\n${s}`;
  mkdirSync(dirname(pgSchema), { recursive: true });
  writeFileSync(pgSchema, s);
}

const schema = isPostgres ? pgSchema : base;
const rel = schema.replace(`${root}/`, "");
const run = (cmd) => {
  console.log(`> ${cmd}`);
  execSync(cmd, { cwd: root, stdio: "inherit", env: process.env });
};

const step = process.argv[2] ?? "generate";
if (isPostgres) writePostgresSchema();
console.log(`Database: ${isPostgres ? "Postgres" : "SQLite"} (${rel})`);

if (["generate", "push", "vercel-build"].includes(step)) run(`npx prisma generate --schema ${rel}`);
if (["push", "vercel-build"].includes(step)) run(`npx prisma db push --skip-generate --accept-data-loss --schema ${rel}`);
if (["seed-if-empty", "vercel-build"].includes(step)) run("npx tsx prisma/seed.ts --if-empty");
if (step === "vercel-build") run("npx next build");
