// Confirmation texts. When CONFIRMATION_WEBHOOK_URL is set, each text is sent
// there as JSON {to, message, booking}, so any SMS or WhatsApp service can
// deliver it. Otherwise it is only recorded, and the dashboard shows it.
import { shortDay, spokenTime, toLocal } from "./time";

export function confirmationText(
  kind: "created" | "rescheduled" | "cancelled",
  b: { ref: string; serviceName: string; start: Date },
  tz: string,
  businessName: string,
  businessPhone: string,
) {
  const l = toLocal(b.start, tz);
  const when = `${shortDay(l.day)} at ${spokenTime(l.minutes)}`;
  const call = businessPhone ? ` Need to change it? Call ${businessPhone}, day or night.` : "";
  if (kind === "created") return `${businessName}: you're booked for a ${b.serviceName} on ${when}. Ref ${b.ref}.${call}`;
  if (kind === "rescheduled") return `${businessName}: your ${b.serviceName} has moved to ${when}. Ref ${b.ref}.${call}`;
  return `${businessName}: your ${b.serviceName} on ${when} (ref ${b.ref}) is cancelled. Call ${businessPhone || "us"} to book again.`;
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
