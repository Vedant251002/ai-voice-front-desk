// The demo businesses' slugs, kept apart from their full profiles so the
// middleware (which runs on the edge) stays small.
export const BUSINESS_SLUGS = ["clinic", "salon", "restaurant", "repair", "office"] as const;
export const BUSINESS_COOKIE = "desk_business";

export function validSlug(s: string | null | undefined): s is (typeof BUSINESS_SLUGS)[number] {
  return !!s && (BUSINESS_SLUGS as readonly string[]).includes(s);
}
