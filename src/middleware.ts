// Optional password for the owner's dashboard (/desk). Set DASHBOARD_PASSWORD
// to turn it on. The call screen and the call and phone APIs stay open,
// because callers use them.
import { NextResponse, type NextRequest } from "next/server";

export function middleware(req: NextRequest) {
  const password = process.env.DASHBOARD_PASSWORD;
  if (!password) return NextResponse.next();
  const header = req.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    try {
      const decoded = atob(header.slice(6));
      if (decoded.slice(decoded.indexOf(":") + 1) === password) return NextResponse.next();
    } catch {
      // fall through to the sign-in prompt
    }
  }
  return new NextResponse("Sign in required", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="Front desk dashboard"' } });
}

export const config = { matcher: ["/desk", "/desk/:path*"] };
