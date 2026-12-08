import { NextResponse, type NextRequest } from "next/server";
import { hasFirebaseEnv, SESSION_COOKIE } from "@/lib/env";

const PROTECTED = ["/dashboard", "/events", "/members", "/notifications", "/reports", "/settings", "/profile", "/payments", "/pay", "/onboarding", "/admin"];

/**
 * Cheap gate only: sends signed-out visitors to /login based on the presence of the session cookie. (Signed-in visitors are bounced away from the auth pages by those pages themselves, after real verification.) The Edge runtime can't run the Firebase Admin SDK,
 * so the cookie is cryptographically verified on the server in lib/auth.ts for every page and action.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!hasFirebaseEnv()) {
    if (pathname === "/setup-required" || pathname.startsWith("/api/") || ["/offline", "/privacy", "/terms"].includes(pathname)) return NextResponse.next();
    return NextResponse.redirect(new URL("/setup-required", request.url));
  }
  const hasSession = request.cookies.has(SESSION_COOKIE);
  const isProtected = PROTECTED.some((p) => pathname === p || pathname.startsWith(p + "/"));
  if (!hasSession && isProtected) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + request.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.json|icons/|images/|offline.html|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
