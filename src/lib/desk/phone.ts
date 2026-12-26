// Handles a phone provider's voice webhook (Twilio style): each request
// carries the call's id (CallSid), what the caller said (SpeechResult) and
// their number (From). The reply is TwiML that speaks and listens again.
import { prisma } from "../db";
import { endCall, say, startCall } from "./store";
import { twiml } from "./twilio";

const FINISHED = new Set(["completed", "canceled", "failed", "busy", "no-answer"]);

export async function handlePhone(params: Record<string, string>, now = new Date()): Promise<string> {
  const sid = params.CallSid?.trim();
  if (!sid) return twiml("Sorry, something went wrong with this call.", { hangup: true });

  const existing = await prisma.call.findUnique({ where: { externalId: sid } });
  if (params.CallStatus && FINISHED.has(params.CallStatus)) {
    if (existing && !existing.endedAt) await endCall(existing.id, now);
    return `<?xml version="1.0" encoding="UTF-8"?><Response/>`;
  }
  if (!existing) {
    const started = await startCall({ channel: "phone", externalId: sid, callerPhone: params.From || null, now });
    return twiml(started.speech);
  }
  if (existing.endedAt) return twiml("Thanks for calling. Goodbye!", { hangup: true });

  const speech = (params.SpeechResult ?? "").trim();
  if (!speech) {
    // Hang up politely after three silences in a row.
    const last = await prisma.turn.findMany({ where: { callId: existing.id, role: "caller" }, orderBy: { id: "desc" }, take: 2 });
    if (last.length === 2 && last.every((t) => !t.text)) {
      await prisma.turn.create({ data: { callId: existing.id, role: "caller", text: "", intent: "silence", at: now } });
      const bye = "I can't hear anything, so I'll hang up now. Please call back any time.";
      await prisma.turn.create({ data: { callId: existing.id, role: "desk", text: bye, at: new Date(now.getTime() + 1) } });
      await endCall(existing.id, now);
      return twiml(bye, { hangup: true });
    }
  }
  const r = await say(existing.id, speech, now);
  return twiml(r.speech, { hangup: r.ended });
}
