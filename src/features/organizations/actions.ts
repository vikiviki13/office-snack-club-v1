"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireContext, requireOrgContext } from "@/lib/auth";
import { C, db } from "@/lib/db/core";
import {
  acceptInvitation,
  assertManager,
  changeMemberRole,
  createInvitation,
  createOrganization,
  removeMember,
  resendInvitation,
  updateOrganizationSettings,
  writeAudit,
} from "@/lib/db/ops";
import { friendlyError } from "@/lib/errors";
import { appUrl, ORG_COOKIE } from "@/lib/env";
import { deleteStorageObject, uploadValidated, validateUpload } from "@/lib/storage";
import { inviteSchema, orgSchema, orgSettingsSchema } from "@/lib/validations";
import { rateLimit } from "@/lib/utils/rate-limit";
import type { ActionState, ApprovalHierarchyConfig, NotificationPreferencesConfig, OrgRole } from "@/types";

const cookieOpts = {
  path: "/",
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  maxAge: 60 * 60 * 24 * 365,
};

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
    return {
      ok: true,
      message: "Invitation created. Copy the link now — it is shown only once.",
      data: { link: `${appUrl()}/invite/${token}` },
    };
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
  const role = String(formData.get("role")) as OrgRole;
  const targetUid = String(formData.get("user_id"));
  const validRoles: OrgRole[] = ["owner", "admin", "organizer", "finance_manager", "payment_verifier", "food_coordinator", "preparation_team", "participant"];
  if (!validRoles.includes(role)) return;
  try {
    await changeMemberRole(user.id, active.org_id, targetUid, role);
  } catch {
    // Handled on next render if invalid
  }
  revalidatePath("/members");
}

export async function resendInvitationAction(formData: FormData) {
  const { user, active } = await requireOrgContext();
  const invitationId = String(formData.get("invitation_id"));
  try {
    const token = await resendInvitation(user.id, active.org_id, invitationId);
    revalidatePath("/members");
    redirect(`/members?resent=${encodeURIComponent(`${appUrl()}/invite/${token}`)}`);
  } catch (e) {
    redirect(`/members?error=${encodeURIComponent(friendlyError(e))}`);
  }
}

export async function updateOrgSettingsAction(formData: FormData): Promise<void> {
  const { user, active } = await requireOrgContext();
  const raw = Object.fromEntries(formData);
  const parsed = orgSettingsSchema.safeParse({
    ...raw,
    default_requires_approval: raw.default_requires_approval === "on" || raw.default_requires_approval === "true",
  });
  if (!parsed.success) {
    redirect(`/settings?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  }

  const logo = formData.get("logo");
  const logoFile = logo instanceof File && logo.size > 0 ? logo : null;
  const logoErr = validateUpload(logoFile, { imagesOnly: true });
  if (logoErr) redirect(`/settings?error=${encodeURIComponent(logoErr)}`);

  let logoPath = active.organizations.logo_path ?? null;
  if (logoFile) {
    const up = await uploadValidated(`org-logos/${active.org_id}`, logoFile);
    if (up.error) redirect(`/settings?error=${encodeURIComponent(up.error)}`);
    if (logoPath && logoPath !== up.path) await deleteStorageObject(logoPath);
    logoPath = up.path!;
  }

  const rolesFor = (key: string, fallback: OrgRole[]): OrgRole[] => {
    const vals = formData.getAll(key).map(String).filter(Boolean) as OrgRole[];
    return vals.length ? vals : fallback;
  };

  const approval_hierarchy: ApprovalHierarchyConfig = {
    event_approval_roles: rolesFor("event_approval_roles", ["owner", "admin"]),
    expense_approval_roles: rolesFor("expense_approval_roles", ["owner", "admin", "finance_manager"]),
    refund_approval_roles: rolesFor("refund_approval_roles", ["owner", "admin", "finance_manager"]),
    settlement_approval_roles: rolesFor("settlement_approval_roles", ["owner", "admin", "finance_manager"]),
  };

  const notification_preferences: NotificationPreferencesConfig = {
    email_enabled: formData.get("email_enabled") === "on",
    in_app_enabled: formData.get("in_app_enabled") === "on",
    event_reminders: formData.get("event_reminders") === "on",
    payment_updates: formData.get("payment_updates") === "on",
    approval_requests: formData.get("approval_requests") === "on",
    task_reminders: formData.get("task_reminders") === "on",
  };

  try {
    await updateOrganizationSettings(user.id, active.org_id, {
      name: parsed.data.name,
      logo_path: logoPath,
      contact_email: parsed.data.contact_email ?? null,
      contact_phone: parsed.data.contact_phone ?? null,
      timezone: parsed.data.timezone,
      default_currency: parsed.data.default_currency,
      date_format: parsed.data.date_format,
      event_defaults: {
        location: parsed.data.default_location ?? "Office Cafeteria",
        contribution_amount: parsed.data.default_contribution,
        visibility: parsed.data.default_visibility,
        requires_approval: parsed.data.default_requires_approval,
      },
      approval_hierarchy,
      notification_preferences,
    });
  } catch (e) {
    redirect(`/settings?error=${encodeURIComponent(friendlyError(e))}`);
  }
  revalidatePath("/", "layout");
  redirect("/settings?saved=1");
}

export async function removeMemberAction(formData: FormData) {
  const { user, active } = await requireOrgContext();
  const targetUid = String(formData.get("user_id"));
  try {
    await removeMember(user.id, active.org_id, targetUid);
  } catch {
    // Handled on next render if invalid
  }
  revalidatePath("/members");
}

export async function revokeInvitationAction(formData: FormData) {
  const { user, active } = await requireOrgContext();
  await assertManager(active.org_id, user.id);
  const invId = String(formData.get("invitation_id"));
  const ref = db().collection(C.invitations).doc(invId);
  const snap = await ref.get();
  if (snap.exists && snap.data()?.org_id === active.org_id) {
    const b = db().batch();
    b.delete(ref);
    writeAudit(b, {
      orgId: active.org_id,
      actorId: user.id,
      action: "invitation.revoked",
      entityType: "invitation",
      entityId: invId,
    });
    await b.commit();
  }
  revalidatePath("/members");
}
