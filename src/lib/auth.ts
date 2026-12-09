import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminAuth } from "@/lib/firebase/admin";
import { getProfile, listMemberships } from "@/lib/db/queries";
import { isManager } from "@/lib/permissions";
import { ORG_COOKIE, SESSION_COOKIE } from "@/lib/env";

export { ORG_COOKIE };

/** Verifies the httpOnly Firebase session cookie and loads the profile and memberships. Returns null when signed out. */
export const getContext = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  let uid: string;
  let email: string;
  try {
    const decoded = await adminAuth().verifySessionCookie(token, false);
    uid = decoded.uid;
    email = decoded.email ?? "";
  } catch {
    return null;
  }
  const [profile, memberships] = await Promise.all([getProfile(uid), listMemberships(uid)]);
  if (!profile) return null;
  const wanted = (await cookies()).get(ORG_COOKIE)?.value;
  const active = memberships.find((m) => m.org_id === wanted) ?? memberships[0] ?? null;
  return { user: { id: uid, email }, profile, memberships, active };
});

export async function requireContext() {
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  return ctx;
}

export async function requireOrgContext() {
  const ctx = await requireContext();
  if (!ctx.active) redirect("/onboarding");
  return { ...ctx, active: ctx.active, isManager: isManager(ctx.active.role, ctx.profile.is_super_admin) };
}

export async function requireManager() {
  const ctx = await requireOrgContext();
  if (!ctx.isManager) redirect("/dashboard");
  return ctx;
}

export { safeNext } from "@/lib/auth-paths";
