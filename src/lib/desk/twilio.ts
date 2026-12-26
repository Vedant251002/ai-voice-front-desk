// Phone calls: TwiML replies and request signatures for a Twilio-style voice
// webhook. Nothing here connects to a phone service; it lets one be pointed
// at /api/phone later.
import { createHmac, timingSafeEqual } from "node:crypto";

export function escapeXml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    // Characters XML doesn't allow at all.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

/** Say something, then listen for the caller's answer (or hang up at the end of the call). */
export function twiml(say: string, opts: { hangup?: boolean; action?: string; voice?: string } = {}) {
  const voice = opts.voice ?? "Polly.Joanna-Neural";
  const sayXml = `<Say voice="${escapeXml(voice)}">${escapeXml(say)}</Say>`;
  const action = escapeXml(opts.action ?? "/api/phone");
  // actionOnEmptyResult: silence comes back to us too, so the desk can ask again.
  const body = opts.hangup
    ? `${sayXml}<Hangup/>`
    : `${sayXml}<Gather input="speech" action="${action}" method="POST" speechTimeout="auto" language="en-US" actionOnEmptyResult="true"/>`;
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`;
}

/** Twilio's signature: HMAC-SHA1 of the full URL followed by each POST field name and value, sorted by name, in base64. */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>) {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + params[k], url);
  return createHmac("sha1", authToken).update(Buffer.from(data, "utf-8")).digest("base64");
}

export function validTwilioSignature(authToken: string, signature: string | null, url: string, params: Record<string, string>) {
  if (!signature) return false;
  const expected = Buffer.from(twilioSignature(authToken, url, params));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
