"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireContext, requireOrgContext } from "@/lib/auth";
import { C, db, membershipId } from "@/lib/db/core";
import { acceptInvitation, assertManager, createInvitation, createOrganization } from "@/lib/db/ops";
import { friendlyError } from "@/lib/errors";
import { appUrl, ORG_COOKIE } from "@/lib/env";
import { inviteSchema, orgSchema } from "@/lib/validations";
import { rateLimit } from "@/lib/utils/rate-limit";
import type { ActionState } from "@/types";

const cookieOpts = { path: "/", httpOnly: true, sameSite: "lax" as const, maxAge: 60 * 60 * 24 * 365 };

export async function createOrganizationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireContext();
  const parsed = orgSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: { name: parsed.error.issues[0].message } };
  try {
    const id = await createOrganization(user.id, parsed.data.name);
    (await cookies()).set(ORG_COOKIE, id, cookieOpts);
  } catch (e) {
    return { error: friendlyError(e) };
  }
  redirect("/dashboard");
}

export async function switchOrganizationAction(formData: FormData) {
  const { memberships } = await requireContext();
  const id = String(formData.get("org_id") ?? "");
  if (memberships.some((m) => m.org_id === id)) (await cookies()).set(ORG_COOKIE, id, cookieOpts);
  revalidatePath("/", "layout");
}

export async function createInvitationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, active, isManager } = await requireOrgContext();
  if (!isManager) return { error: "Only organizers can invite people." };
  const parsed = inviteSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: { email: parsed.error.issues[0].message } };
  if (!rateLimit(`invite:${user.id}`, 20, 60 * 60_000).ok) return { error: "Too many invitations. Try again later." };
  try {
    const token = await createInvitation(user.id, active.org_id, parsed.data.email, parsed.data.role);
    revalidatePath("/members");
    return { ok: true, message: "Invitation created. Copy the link now — it is shown only once.", data: { link: `${appUrl()}/invite/${token}` } };
  } catch (e) {
    return { error: friendlyError(e) };
  }
}

export async function acceptInvitationAction(formData: FormData): Promise<void> {
  const { user } = await requireContext();
  const token = String(formData.get("token") ?? "");
  let orgId: string;
  try {
    orgId = await acceptInvitation(user.id, token);
  } catch (e) {
    redirect(`/invite/${encodeURIComponent(token)}?error=${encodeURIComponent(friendlyError(e))}`);
  }
  (await cookies()).set(ORG_COOKIE, orgId, cookieOpts);
  revalidatePath("/", "layout");
  redirect("/dashboard");
}

export async function changeRoleAction(formData: FormData) {
  const { user, active } = await requireOrgContext();
  const role = String(formData.get("role"));
  const targetUid = String(formData.get("user_id"));
  if (!["admin", "organizer", "participant"].includes(role) || targetUid === user.id) return;
  await assertManager(active.org_id, user.id, true);
  const ref = db().collection(C.memberships).doc(membershipId(active.org_id, targetUid));
  if ((await ref.get()).exists) await ref.update({ role });
  revalidatePath("/members");
}

export async function removeMemberAction(formData: FormData) {
  const { user, active } = await requireOrgContext();
  const targetUid = String(formData.get("user_id"));
  if (targetUid === user.id) return;
  await assertManager(active.org_id, user.id, true);
  await db().collection(C.memberships).doc(membershipId(active.org_id, targetUid)).delete();
  revalidatePath("/members");
}

export async function revokeInvitationAction(formData: FormData) {
  const { user, active } = await requireOrgContext();
  await assertManager(active.org_id, user.id);
  const ref = db().collection(C.invitations).doc(String(formData.get("invitation_id")));
  const snap = await ref.get();
  if (snap.exists && snap.data()?.org_id === active.org_id) await ref.delete();
  revalidatePath("/members");
}
