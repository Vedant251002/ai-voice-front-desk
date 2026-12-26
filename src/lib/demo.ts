// Public demo mode (DEMO_MODE=1): the owner's pages stay open to look at,
// but every change there is refused on the server. Callers can still make,
// move and cancel bookings, within the per-visitor limits.
export function isDemo() {
  const v = (process.env.DEMO_MODE ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes" || v === "on";
}

export const DEMO_REFUSAL = "This is a public demo, so changes in the dashboard are switched off. Everything here resets daily.";

/** The visitor's address as the hosting platform reports it. */
export function visitorIp(headers: Headers) {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "local";
}
