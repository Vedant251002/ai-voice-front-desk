// The website call: start a call, send what the caller said, end the call.
// Public, so it's limited per visitor: requests per minute (in memory, per
// server instance), calls and bookings per hour (in the database, shared by
// every instance), and the size of each request.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { allow } from "@/lib/limit";
import { visitorIp } from "@/lib/demo";
import { CallError, endCall, LIMITS, say, startCall, takeQuota } from "@/lib/desk/store";
import { BUSINESS_SLUGS } from "@/lib/slugs";

export const dynamic = "force-dynamic";

const MAX_BODY = 4_000;

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), business: z.enum(BUSINESS_SLUGS).optional() }),
  z.object({ action: z.literal("say"), callId: z.number().int().positive(), text: z.string().max(500) }),
  z.object({ action: z.literal("end"), callId: z.number().int().positive() }),
]);

export async function POST(req: NextRequest) {
  const ip = visitorIp(req.headers);
  if (!allow(`call:${ip}`, 40, 60_000)) return NextResponse.json({ error: "Too many requests. Please wait a moment." }, { status: 429 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return NextResponse.json({ error: "That request is too large." }, { status: 413 });
  const raw = await req.text().catch(() => "");
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "That request is too large." }, { status: 413 });
  let json: unknown = null;
  try {
    json = JSON.parse(raw);
  } catch {
    // handled below
  }
  const parsed = Body.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const body = parsed.data;
  try {
    if (body.action === "start") {
      if (!(await takeQuota(`call:${ip}`, LIMITS.callsPerHour))) return NextResponse.json({ error: "You've started a lot of calls in the last hour. Please try again a little later." }, { status: 429 });
      return NextResponse.json(await startCall({ channel: "web", business: body.business }));
    }
    if (body.action === "say") return NextResponse.json(await say(body.callId, body.text, new Date(), { visitor: ip }));
    await endCall(body.callId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof CallError) return NextResponse.json({ error: err.message }, { status: 409 });
    console.error(err);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}
