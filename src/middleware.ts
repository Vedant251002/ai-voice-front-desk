// Runs before the call screen and the owner's pages.
// - `?b=salon` in the address picks the business to show, and is remembered
//   in a cookie so the choice carries over between the call screen and the
//   dashboard.
// - Optional password for the owner's dashboard (/desk): set
//   DASHBOARD_PASSWORD to turn it on. It applies in demo mode too. The call
//   screen and the call and phone APIs stay open, because callers use them.
import { NextResponse, type NextRequest } from "next/server";
import { BUSINESS_COOKIE, validSlug } from "./lib/slugs";

function signedIn(req: NextRequest, password: string) {
  const header = req.headers.get("authorization") ?? "";
  if (!header.startsWith("Basic ")) return false;
  try {
    const decoded = atob(header.slice(6));
    return decoded.slice(decoded.indexOf(":") + 1) === password;
  } catch {
    return false;
  }
}

export function middleware(req: NextRequest) {
  const password = process.env.DASHBOARD_PASSWORD;
  if (password && req.nextUrl.pathname.startsWith("/desk") && !signedIn(req, password)) {
    return new NextResponse("Sign in required", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="Front desk dashboard"' } });
  }
  const pick = req.nextUrl.searchParams.get("b");
  if (!validSlug(pick)) return NextResponse.next();
  // Pass the choice on to this request's pages as well as remembering it.
  const headers = new Headers(req.headers);
  const others = (req.headers.get("cookie") ?? "")
    .split(/;\s*/)
    .filter((c) => c && !c.startsWith(`${BUSINESS_COOKIE}=`));
  headers.set("cookie", [...others, `${BUSINESS_COOKIE}=${pick}`].join("; "));
  const res = NextResponse.next({ request: { headers } });
  res.cookies.set(BUSINESS_COOKIE, pick, { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 180 });
  return res;
}

export const config = { matcher: ["/", "/desk", "/desk/:path*"] };
