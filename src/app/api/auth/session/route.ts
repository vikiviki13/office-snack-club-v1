import { NextResponse } from "next/server";
import { z } from "zod";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
import { rateLimit } from "@/lib/utils/rate-limit";
import { SESSION_COOKIE } from "@/lib/env";
import { C, nowIso } from "@/lib/db/core";

export const runtime = "nodejs";
const FIVE_DAYS_MS = 5 * 24 * 60 * 60 * 1000;
const body = z.object({ idToken: z.string().min(20), fullName: z.string().trim().max(80).optional(), phone: z.string().trim().max(20).optional() });

/** Exchanges a freshly issued Firebase ID token for an httpOnly session cookie, and creates the user profile on first sign-in. */
export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!rateLimit(`session:${ip}`, 30, 10 * 60_000).ok) return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try {
    const decoded = await adminAuth().verifyIdToken(parsed.data.idToken, true);
    // Only accept tokens from a sign-in that just happened
    if (Date.now() / 1000 - decoded.auth_time > 5 * 60) return NextResponse.json({ error: "Sign in again" }, { status: 401 });

    const ref = adminDb().collection(C.users).doc(decoded.uid);
    const snap = await ref.get();
    const email = (decoded.email ?? "").toLowerCase();
    if (!snap.exists) {
      const phone = parsed.data.phone?.replace(/[\s()-]/g, "");
      await ref.set({
        full_name: parsed.data.fullName || (decoded.name as string | undefined) || email.split("@")[0], email,
        phone: phone && /^\+?[0-9]{8,15}$/.test(phone) ? phone : null, avatar_url: null, is_super_admin: false, created_at: nowIso(),
      });
    }
    const cookie = await adminAuth().createSessionCookie(parsed.data.idToken, { expiresIn: FIVE_DAYS_MS });
    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE, cookie, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: FIVE_DAYS_MS / 1000 });
    return res;
  } catch {
    return NextResponse.json({ error: "Could not sign you in" }, { status: 401 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}
