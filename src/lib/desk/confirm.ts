// Confirmation texts. When CONFIRMATION_WEBHOOK_URL is set, each text is sent
// there as JSON {to, message, booking}, so any SMS or WhatsApp service can
// deliver it. Otherwise it is only recorded, and the dashboard shows it.
import { rulesFor } from "./profiles";
import type { Rules } from "./types";
import { type BookingLike, detailPhrases, detailSuffix, whatText, whenText } from "./wording";

export function confirmationText(
  kind: "created" | "rescheduled" | "cancelled",
  b: BookingLike & { ref: string },
  tz: string,
  businessName: string,
  businessPhone: string,
  rules: Rules = rulesFor("clinic"),
) {
  const when = whenText(b.start, tz, rules);
  const what = whatText(b);
  const extra = detailPhrases(b, rules);
  const details = detailSuffix(extra);
  const on = rules.scheduling.type === "windows" ? `on ${when.replace(", ", ", arriving ")}` : `on ${when}`;
  const call = businessPhone ? ` Need to change it? Call ${businessPhone}, day or night.` : "";
  const your = what.replace(/^(a|an) /, "");
  if (kind === "created") return `${businessName}: you're booked for ${what}${details} ${on}. Ref ${b.ref}.${call}`;
  if (kind === "rescheduled") return `${businessName}: your ${your} has moved to ${when}. Ref ${b.ref}.${call}`;
  return `${businessName}: your ${your} on ${when} (ref ${b.ref}) is cancelled. Call ${businessPhone || "us"} to book again.`;
}

export async function sendConfirmation(input: { to: string; message: string; booking: unknown }): Promise<"Recorded" | "Sent" | "Failed"> {
  const url = process.env.CONFIRMATION_WEBHOOK_URL;
  if (!url) return "Recorded";
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(8_000),
    });
    return res.ok ? "Sent" : "Failed";
  } catch {
    return "Failed";
  }
}
