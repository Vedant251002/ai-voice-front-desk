// The business the visitor is looking at: from `?b=` in the address, or the
// cookie the middleware sets from it, so the call screen's choice carries
// over to the dashboard.
import { cookies } from "next/headers";
import { businessBySlug } from "./desk/store";
import { BUSINESS_COOKIE, validSlug } from "./slugs";

export async function currentBusiness(param?: string | null) {
  const fromCookie = cookies().get(BUSINESS_COOKIE)?.value;
  const slug = validSlug(param) ? param : validSlug(fromCookie) ? fromCookie : null;
  return businessBySlug(slug);
}
