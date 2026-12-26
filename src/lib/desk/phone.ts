// Handles a phone provider's voice webhook (Twilio style): each request
// carries the call's id (CallSid), what the caller said (SpeechResult) and
// their number (From). The reply is TwiML that speaks and listens again.
// The call's state is in the database, so any server instance can answer.
import { prisma } from "../db";
import { endCall, say, startCall, takeQuota } from "./store";
import { twiml } from "./twilio";

const FINISHED = new Set(["completed", "canceled", "failed", "busy", "no-answer"]);

export async function handlePhone(params: Record<string, string>, now = new Date(), opts: { business?: string | null; action?: string } = {}): Promise<string> {
  const sid = params.CallSid?.trim();
  const reply = (text: string, o: { hangup?: boolean } = {}) => twiml(text, { ...o, action: opts.action });
  if (!sid) return reply("Sorry, something went wrong with this call.", { hangup: true });

  const existing = await prisma.call.findUnique({ where: { externalId: sid } });
  if (params.CallStatus && FINISHED.has(params.CallStatus)) {
    if (existing && !existing.endedAt) await endCall(existing.id, now);
    return `<?xml version="1.0" encoding="UTF-8"?><Response/>`;
  }
  if (!existing) {
    if (params.From && !(await takeQuota(`phone:${params.From}`, 30, now))) return reply("Sorry, we can't take more calls from this number right now. Please try again later.", { hangup: true });
    const started = await startCall({ channel: "phone", externalId: sid, callerPhone: params.From || null, now, business: opts.business });
    return reply(started.speech);
  }
  if (existing.endedAt) return reply("Thanks for calling. Goodbye!", { hangup: true });

  const speech = (params.SpeechResult ?? "").trim().slice(0, 500);
  if (!speech) {
    // Hang up politely after three silences in a row.
    const last = await prisma.turn.findMany({ where: { callId: existing.id, role: "caller" }, orderBy: { id: "desc" }, take: 2 });
    if (last.length === 2 && last.every((t) => !t.text)) {
      const bye = "I can't hear anything, so I'll hang up now. Please call back any time.";
      await prisma.turn.createMany({
        data: [
          { callId: existing.id, role: "caller", text: "", intent: "silence", at: now },
          { callId: existing.id, role: "desk", text: bye, at: new Date(now.getTime() + 1) },
        ],
      });
      await endCall(existing.id, now);
      return reply(bye, { hangup: true });
    }
  }
  const r = await say(existing.id, speech, now, { visitor: params.From ? `phone:${params.From}` : undefined });
  return reply(r.speech, { hangup: r.ended });
}
