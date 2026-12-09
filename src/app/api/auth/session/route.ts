import { NextResponse } from "next/server";
import { z } from "zod";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
import { clientIp, rateLimit } from "@/lib/utils/rate-limit";
import { SESSION_COOKIE } from "@/lib/env";
import { C, nowIso } from "@/lib/db/core";
import { profileSchema } from "@/lib/validations";

export const runtime = "nodejs";
const FIVE_DAYS_MS = 5 * 24 * 60 * 60 * 1000;
  const body = z.object({ idToken: z.string().min(20), fullName: z.string().trim().max(80).optional(), phone: z.string().trim().max(32).optional() });

/** Exchanges a freshly issued Firebase ID token for an httpOnly session cookie, and creates the user profile on first sign-in. */
export async function POST(request: Request) {
  const limit = await rateLimit(`session:${clientIp(request.headers)}`, 30, 10 * 60_000);
  if (!limit.ok) return NextResponse.json({ error: limit.unavailable ? "Sign-in is temporarily unavailable." : "Too many attempts. Try again later." }, { status: limit.unavailable ? 503 : 429, headers: { "Retry-After": String(limit.retryAfterSec) } });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try {
    const decoded = await adminAuth().verifyIdToken(parsed.data.idToken, true);
    // Only accept tokens from a sign-in that just happened
    if (Date.now() / 1000 - decoded.auth_time > 5 * 60) return NextResponse.json({ error: "Sign in again" }, { status: 401 });

    const email = (decoded.email ?? "").toLowerCase();
    if (!email) return NextResponse.json({ error: "A verified email address is required" }, { status: 401 });
    // Identity comes only from the verified Firebase token. Create once, transactionally; retries never overwrite a profile.
    const ref = adminDb().collection(C.users).doc(decoded.uid);
    const existing = await ref.get();
    const oldProfile = existing.data() as { full_name?: string; phone?: string | null } | undefined;
    const creating = !existing.exists;
    const fillingMissingPhone = Boolean(!creating && oldProfile?.phone == null && parsed.data.phone);
    if (creating || fillingMissingPhone) {
      const fallbackName = (decoded.name as string | undefined) || email.split("@")[0];
      const proposedProfile = profileSchema.safeParse({
        full_name: creating ? parsed.data.fullName || (fallbackName.length >= 2 ? fallbackName : "Member") : oldProfile?.full_name || "Member",
        phone: parsed.data.phone,
      });
      if (!proposedProfile.success) return NextResponse.json({ error: "Registration profile is invalid", fieldErrors: Object.fromEntries(proposedProfile.error.issues.map((issue) => [String(issue.path[0]), issue.message])) }, { status: 400 });
      await adminDb().runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
          tx.set(ref, { full_name: proposedProfile.data.full_name, email, phone: proposedProfile.data.phone ?? null, avatar_url: null, is_super_admin: false, created_at: nowIso() });
        } else if (snap.data()?.phone == null && proposedProfile.data.phone) {
          tx.update(ref, { phone: proposedProfile.data.phone });
        }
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
