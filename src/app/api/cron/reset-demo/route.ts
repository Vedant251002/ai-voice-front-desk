// Fresh demo data once a day (Vercel Cron calls this; see vercel.json). It
// wipes the database and seeds it again with dates relative to now. Only
// runs with the secret: Vercel sends "Authorization: Bearer <CRON_SECRET>"
// by itself when CRON_SECRET is set. With no CRON_SECRET it always refuses.
import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { seedDemo } from "@/lib/desk/demoData";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return req.headers.get("authorization") === `Bearer ${secret}`;
}

export async function GET(req: NextRequest) {
  if (!authorised(req)) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  const started = Date.now();
  const counts = await seedDemo(prisma);
  return NextResponse.json({ ok: true, ...counts, seconds: Math.round((Date.now() - started) / 100) / 10 });
}

export const POST = GET;
