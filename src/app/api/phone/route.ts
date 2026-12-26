// Voice webhook for a phone provider (Twilio style). Point a phone number's
// "a call comes in" webhook at https://your-site/api/phone (HTTP POST). Add
// ?b=salon (or another business) to answer for a business other than the
// first one.
import { type NextRequest } from "next/server";
import { allow } from "@/lib/limit";
import { visitorIp } from "@/lib/demo";
import { handlePhone } from "@/lib/desk/phone";
import { twiml, validTwilioSignature } from "@/lib/desk/twilio";
import { validSlug } from "@/lib/slugs";

export const dynamic = "force-dynamic";

const xml = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/xml; charset=utf-8" } });

export async function POST(req: NextRequest) {
  if (Number(req.headers.get("content-length") ?? 0) > 20_000) return new Response("Too large", { status: 413 });
  const form = await req.formData().catch(() => null);
  if (!form) return xml(twiml("Sorry, something went wrong.", { hangup: true }), 400);
  const params: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") params[k] = v.slice(0, 2000);

  const token = process.env.TWILIO_AUTH_TOKEN;
  if (token) {
    const url = process.env.PUBLIC_URL ? `${process.env.PUBLIC_URL.replace(/\/$/, "")}/api/phone${req.nextUrl.search}` : req.url;
    if (!validTwilioSignature(token, req.headers.get("x-twilio-signature"), url, params)) return new Response("Invalid signature", { status: 403 });
  }
  // In-memory limits, per server instance.
  if (!allow(`phone:${params.CallSid ?? "none"}`, 60, 60_000) || !allow(`phone-ip:${visitorIp(req.headers)}`, 120, 60_000)) return xml(twiml("Sorry, please try again in a moment.", { hangup: true }), 429);
  const b = req.nextUrl.searchParams.get("b");
  try {
    return xml(await handlePhone(params, new Date(), { business: validSlug(b) ? b : null, action: validSlug(b) ? `/api/phone?b=${b}` : undefined }));
  } catch (err) {
    console.error(err);
    return xml(twiml("Sorry, something went wrong on our side. Please call back in a few minutes.", { hangup: true }));
  }
}
