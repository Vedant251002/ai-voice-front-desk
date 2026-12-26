// The website call: start a call, send what the caller said, end the call.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { allow } from "@/lib/limit";
import { CallError, endCall, say, startCall } from "@/lib/desk/store";

export const dynamic = "force-dynamic";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("say"), callId: z.number().int().positive(), text: z.string().max(500) }),
  z.object({ action: z.literal("end"), callId: z.number().int().positive() }),
]);

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.ip || "local";
  if (!allow(`call:${ip}`, 40, 60_000)) return NextResponse.json({ error: "Too many requests. Please wait a moment." }, { status: 429 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const body = parsed.data;
  try {
    if (body.action === "start") return NextResponse.json(await startCall({ channel: "web" }));
    if (body.action === "say") return NextResponse.json(await say(body.callId, body.text));
    await endCall(body.callId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof CallError) return NextResponse.json({ error: err.message }, { status: 409 });
    console.error(err);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}
