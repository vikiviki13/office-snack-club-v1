"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireContext, requireManager, requireOrgContext } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import { cancelEventSchema, eventSchema, eventWizardSchema, joinDietarySchema, settlementCloseSchema, settlementReviewSchema, templateSchema } from "@/lib/validations";
import { deleteStorageObject, uploadValidated, validateUpload } from "@/lib/storage";
import { isoToZonedInput, zonedInputToIso } from "@/lib/utils/format";
import { ORG_COOKIE } from "@/lib/env";
import { C, getById } from "@/lib/db/core";
import {
  approveParticipant,
  archiveEvent,
  bulkMarkUncollected,
  checkInByCode,
  createEvent,
  createEventTemplate,
  deleteDraftEvent,
  deleteEventTemplate,
  expireWaitlistOffers,
  finalizeAndCloseSettlement,
  getRole,
  joinByToken,
  joinEvent,
  leaveEvent,
  markAttendance,
  markDistribution,
  promoteNextWaitlisted,
  removeParticipant,
  saveSettlementReview,
  setComplimentary,
  setEventStatus,
  setPrepStage,
  updateEvent,
  type EventRow,
} from "@/lib/db/ops";
import type { ActionState, AttendanceStatus, DistributionStatus, EventStatus, PrepStage, SnackEvent } from "@/types";

const orgCookieOpts = {
  path: "/",
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  maxAge: 60 * 60 * 24 * 365,
};

function toRow(data: ReturnType<typeof eventSchema.parse>, tz: string): EventRow {
  return {
    title: data.title,
    dish_name: data.dish_name,
    dish_description: data.dish_description ?? null,
    event_date: data.event_date,
    contribution_amount: data.is_free ? 0 : data.contribution_amount,
    currency: data.currency,
    collection_deadline: zonedInputToIso(data.collection_deadline, tz),
    serving_time: zonedInputToIso(data.serving_time, tz),
    end_time: data.end_time ? zonedInputToIso(data.end_time, tz) : null,
    location: data.location,
    max_participants: data.max_participants,
    organizer_id: data.organizer_id,
    description: data.description ?? null,
    special_instructions: data.special_instructions ?? null,
    visibility: data.visibility,
    payment_method: data.payment_method,
    category: data.category,
    is_free: Boolean(data.is_free),
  };
}

function flatten(issues: { path: PropertyKey[]; message: string }[]) {
  const out: Record<string, string> = {};
  for (const i of issues) out[String(i.path[0] ?? "form")] ??= i.message;
  return out;
}

export async function saveEventAction(formData: FormData): Promise<ActionState> {
  const { user, active } = await requireManager();
  const parsed = eventSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: flatten(parsed.error.issues) };
  const organizerRole = await getRole(active.org_id, parsed.data.organizer_id);
  if (!organizerRole || organizerRole === "participant") {
    return { fieldErrors: { organizer_id: "Choose an organizer from this organization" } };
  }
  const photo = formData.get("dish_photo");
  const photoFile = photo instanceof File && photo.size > 0 ? photo : null;
  const photoErr = validateUpload(photoFile, { imagesOnly: true });
  if (photoErr) return { fieldErrors: { dish_photo: photoErr } };

  const row = toRow(parsed.data, active.organizations.timezone);
  const editingId = String(formData.get("id") ?? "");
  let eventId = editingId;
  try {
    let photoPath: string | undefined;
    if (photoFile) {
      const up = await uploadValidated(`dish-photos/${active.org_id}`, photoFile);
      if (up.error) return { fieldErrors: { dish_photo: up.error } };
      photoPath = up.path;
    }
    if (editingId) {
      const existing = await getById<SnackEvent>(C.events, editingId);
      if (!existing || existing.org_id !== active.org_id) return { error: "Event not found." };
      await updateEvent(user.id, editingId, { ...row, ...(photoPath ? { dish_photo_path: photoPath } : {}) });
      if (photoPath && existing.dish_photo_path && existing.dish_photo_path !== photoPath) {
        await deleteStorageObject(existing.dish_photo_path);
      }
    } else {
      eventId = await createEvent(user.id, active.org_id, row, photoPath);
    }
  } catch (e) {
    return { error: friendlyError(e) };
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}`);
}

export async function saveEventWizardAction(formData: FormData): Promise<ActionState> {
  const { user, active } = await requireManager();
  const raw = Object.fromEntries(formData);
  const parseJson = <T>(val: FormDataEntryValue | null, fallback: T): T => {
    if (typeof val !== "string" || !val.trim()) return fallback;
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  };

  const payload = {
    ...raw,
    is_free: raw.is_free === "true",
    waitlist_enabled: raw.waitlist_enabled === "true",
    requires_approval: raw.requires_approval === "true",
    proof_required: raw.proof_required === "true",
    target_departments: parseJson<string[]>(formData.get("target_departments"), []),
    target_groups: parseJson<string[]>(formData.get("target_groups"), []),
    food_plan: parseJson(formData.get("food_plan"), []),
    budget_categories: parseJson(formData.get("budget_categories"), []),
  };

  const parsed = eventWizardSchema.safeParse(payload);
  if (!parsed.success) return { fieldErrors: flatten(parsed.error.issues) };

  const organizerRole = await getRole(active.org_id, parsed.data.organizer_id);
  if (!organizerRole || organizerRole === "participant") {
    return { fieldErrors: { organizer_id: "Choose an organizer from this organization" } };
  }

  const photo = formData.get("dish_photo");
  const photoFile = photo instanceof File && photo.size > 0 ? photo : null;
  const photoErr = validateUpload(photoFile, { imagesOnly: true });
  if (photoErr) return { fieldErrors: { dish_photo: photoErr } };

  const tz = active.organizations.timezone;
  const d = parsed.data;
  const row: EventRow = {
    ...toRow(d, tz),
    participation_scope: d.participation_scope,
    target_departments: d.target_departments,
    target_groups: d.target_groups,
    waitlist_enabled: d.waitlist_enabled,
    registration_requirements: d.registration_requirements ?? null,
    food_plan: d.food_plan,
    estimated_budget: d.estimated_budget,
    expected_participants: d.expected_participants,
    budget_categories: d.budget_categories,
    requires_approval: d.requires_approval,
    proof_required: d.proof_required,
    payment_instructions: d.payment_instructions ?? null,
    upi_id_override: d.upi_id_override ?? null,
  };

  const editingId = String(formData.get("id") ?? "");
  const intent = String(formData.get("intent") ?? "draft"); // "draft" | "submit_approval" | "publish"
  let eventId = editingId;

  try {
    let photoPath: string | undefined;
    if (photoFile) {
      const up = await uploadValidated(`dish-photos/${active.org_id}`, photoFile);
      if (up.error) return { fieldErrors: { dish_photo: up.error } };
      photoPath = up.path;
    }

    if (editingId) {
      const existing = await getById<SnackEvent>(C.events, editingId);
      if (!existing || existing.org_id !== active.org_id) return { error: "Event not found." };
      await updateEvent(user.id, editingId, { ...row, ...(photoPath ? { dish_photo_path: photoPath } : {}) });
      if (photoPath && existing.dish_photo_path && existing.dish_photo_path !== photoPath) {
        await deleteStorageObject(existing.dish_photo_path);
      }
    } else {
      eventId = await createEvent(user.id, active.org_id, row, photoPath);
    }

    if (intent === "submit_approval") {
      await setEventStatus(user.id, eventId, "pending_approval");
    } else if (intent === "publish") {
      await setEventStatus(user.id, eventId, "open_for_joining");
    }
  } catch (e) {
    return { error: friendlyError(e) };
  }

  revalidatePath("/", "layout");
  redirect(`/events/${eventId}`);
}

export async function duplicateEventAction(formData: FormData) {
  const { user, active } = await requireManager();
  const src = await getById<SnackEvent>(C.events, String(formData.get("event_id")));
  if (!src || src.org_id !== active.org_id) redirect("/events");

  const tz = active.organizations.timezone;
  const day = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const origDeadlineLocal = isoToZonedInput(src.collection_deadline, tz);
  const newDeadlineIso = zonedInputToIso(`${day}T${origDeadlineLocal.slice(11, 16)}`, tz);
  const deltaMs = Math.max(0, new Date(src.serving_time).getTime() - new Date(src.collection_deadline).getTime());
  const newServingIso = new Date(new Date(newDeadlineIso).getTime() + deltaMs).toISOString();

  const id = await createEvent(
    user.id,
    active.org_id,
    {
      title: `${src.title} (Copy)`,
      dish_name: src.dish_name,
      dish_description: src.dish_description,
      event_date: day,
      contribution_amount: src.contribution_amount,
      currency: src.currency,
      collection_deadline: newDeadlineIso,
      serving_time: newServingIso,
      end_time: src.end_time ? new Date(new Date(newServingIso).getTime() + Math.max(0, new Date(src.end_time).getTime() - new Date(src.serving_time).getTime())).toISOString() : null,
      location: src.location,
      max_participants: src.max_participants,
      organizer_id: src.organizer_id,
      description: src.description,
      special_instructions: src.special_instructions,
      visibility: src.visibility,
      payment_method: src.payment_method,
      category: src.category,
      participation_scope: src.participation_scope,
      waitlist_enabled: src.waitlist_enabled,
      food_plan: src.food_plan,
      estimated_budget: src.estimated_budget,
      expected_participants: src.expected_participants,
      budget_categories: src.budget_categories,
      requires_approval: src.requires_approval,
      is_free: src.is_free,
      proof_required: src.proof_required,
      payment_instructions: src.payment_instructions,
    },
    src.dish_photo_path,
  );
  revalidatePath("/", "layout");
  redirect(`/events/${id}/edit`);
}

export async function setEventStatusAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const id = String(formData.get("event_id"));
  const status = String(formData.get("status")) as EventStatus;
  const reason = formData.get("reason") ? String(formData.get("reason")) : undefined;
  let error: string | undefined;
  try {
    await setEventStatus(user.id, id, status, reason);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  if (error) redirect(`/events/${id}?error=${encodeURIComponent(error)}`);
}

export async function cancelEventAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const parsed = cancelEventSchema.safeParse({
    event_id: formData.get("event_id"),
    reason: formData.get("reason"),
  });
  const id = String(formData.get("event_id") ?? "");
  if (!parsed.success) {
    redirect(`/events/${id}?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  }
  let error: string | undefined;
  try {
    await setEventStatus(user.id, parsed.data.event_id, "cancelled", parsed.data.reason);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  if (error) redirect(`/events/${id}?error=${encodeURIComponent(error)}`);
}

export async function archiveEventAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const id = String(formData.get("event_id"));
  const archived = formData.get("archived") === "true";
  let error: string | undefined;
  try {
    await archiveEvent(user.id, id, archived);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  if (error) redirect(`/events/${id}?error=${encodeURIComponent(error)}`);
}

export async function setPrepStageAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const id = String(formData.get("event_id"));
  let error: string | undefined;
  try {
    await setPrepStage(user.id, id, String(formData.get("stage")) as PrepStage);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  if (error) redirect(`/events/${id}/preparation?error=${encodeURIComponent(error)}`);
}

export async function deleteDraftEventAction(formData: FormData) {
  const { user } = await requireManager();
  try {
    await deleteDraftEvent(user.id, String(formData.get("event_id")));
  } catch {
    /* shown on next load */
  }
  revalidatePath("/", "layout");
  redirect("/events");
}

export async function setComplimentaryAction(formData: FormData) {
  const { user } = await requireManager();
  const id = String(formData.get("event_id"));
  let error: string | undefined;
  try {
    await setComplimentary(user.id, id, Number(formData.get("complimentary")));
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  if (error) redirect(`/events/${id}/preparation?error=${encodeURIComponent(error)}`);
}

export async function joinEventAction(formData: FormData): Promise<void> {
  const { user } = await requireOrgContext();
  const id = String(formData.get("event_id"));
  const dietary = joinDietarySchema.safeParse({
    dietary_preference: formData.get("dietary_preference") || undefined,
    dietary_notes: formData.get("dietary_notes") || undefined,
    allergies: formData.get("allergies") || undefined,
  });
  let target = `/events/${id}`;
  try {
    const res = await joinEvent(user.id, id, dietary.success ? dietary.data : {});
    if (res.pendingApproval) target = `/events/${id}?pending_approval=1`;
    else if (res.waitlisted) target = `/events/${id}?waitlisted=1`;
    else target = `/pay/${res.paymentId}`;
  } catch (e) {
    target = `/events/${id}?error=${encodeURIComponent(friendlyError(e))}`;
  }
  revalidatePath("/", "layout");
  redirect(target);
}

export async function leaveEventAction(formData: FormData): Promise<void> {
  const { user } = await requireOrgContext();
  const id = String(formData.get("event_id"));
  let error: string | undefined;
  try {
    await leaveEvent(user.id, id);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  redirect(error ? `/events/${id}?error=${encodeURIComponent(error)}` : `/events/${id}`);
}

export async function removeParticipantsAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id"));
  let failed = 0;
  for (const id of formData.getAll("participant_id").map(String)) {
    try {
      await removeParticipant(user.id, id);
    } catch {
      failed++;
    }
  }
  revalidatePath("/", "layout");
  redirect(
    `/events/${eventId}/participants${failed ? `?error=${encodeURIComponent(`${failed} could not be removed (paid participants need a refund first)`)}` : ""}`,
  );
}

export async function bulkParticipantAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id"));
  const op = String(formData.get("bulk_op") ?? "remove");
  const ids = formData.getAll("participant_id").map(String);
  if (ids.length === 0) redirect(`/events/${eventId}/participants?error=${encodeURIComponent("Select at least one participant")}`);

  let failed = 0;
  for (const id of ids) {
    try {
      if (op === "approve") await approveParticipant(user.id, id);
      else if (op === "checkin") await markAttendance(user.id, id, "checked_in");
      else if (op === "absent") await markAttendance(user.id, id, "absent", { correction: true });
      else await removeParticipant(user.id, id);
    } catch {
      failed++;
    }
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}/participants${failed ? `?error=${encodeURIComponent(`${failed} operation(s) could not be completed`)}` : ""}`);
}

export async function registerMembersAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id"));
  const userIds = formData.getAll("user_id").map(String).filter(Boolean);
  if (userIds.length === 0) redirect(`/events/${eventId}/participants?error=${encodeURIComponent("Select at least one member")}`);

  let failed = 0;
  for (const uid of userIds) {
    try {
      await joinEvent(uid, eventId, { byManager: user.id });
    } catch {
      failed++;
    }
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}/participants${failed ? `?error=${encodeURIComponent(`${failed} member(s) could not be registered`)}` : ""}`);
}

export async function promoteWaitlistAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id"));
  let error: string | undefined;
  try {
    const promoted = await promoteNextWaitlisted(user.id, eventId);
    if (!promoted) error = "No waitlisted participants to promote";
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}/participants${error ? `?error=${encodeURIComponent(error)}` : ""}`);
}

export async function expireWaitlistAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id"));
  let error: string | undefined;
  try {
    await expireWaitlistOffers(user.id, eventId);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}/participants${error ? `?error=${encodeURIComponent(error)}` : ""}`);
}

export async function markAttendanceAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id"));
  const partId = String(formData.get("participant_id"));
  const status = String(formData.get("status")) as AttendanceStatus;
  const correction = formData.get("correction") === "true";
  const note = formData.get("note") ? String(formData.get("note")) : undefined;
  let error: string | undefined;
  try {
    await markAttendance(user.id, partId, status, { correction, note });
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}/participants${error ? `?error=${encodeURIComponent(error)}` : ""}`);
}

export async function checkInByCodeAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id"));
  const code = String(formData.get("code") ?? "");
  let error: string | undefined;
  try {
    await checkInByCode(user.id, eventId, code);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}/participants${error ? `?error=${encodeURIComponent(error)}` : "?checked_in=1"}`);
}

export async function markDistributionAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id"));
  const partId = String(formData.get("participant_id"));
  const status = String(formData.get("status")) as DistributionStatus;
  let error: string | undefined;
  try {
    await markDistribution(user.id, partId, status);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}/distribution${error ? `?error=${encodeURIComponent(error)}` : ""}`);
}

export async function bulkMarkUncollectedAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id"));
  let error: string | undefined;
  try {
    await bulkMarkUncollected(user.id, eventId);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}/distribution${error ? `?error=${encodeURIComponent(error)}` : ""}`);
}

export async function joinByTokenAction(formData: FormData): Promise<void> {
  const { user } = await requireContext();
  const token = String(formData.get("token"));
  let target: string;
  let eventId = "";
  try {
    eventId = await joinByToken(user.id, token);
    const ev = await getById<SnackEvent>(C.events, eventId);
    if (ev) (await cookies()).set(ORG_COOKIE, ev.org_id, orgCookieOpts);
    const res = await joinEvent(user.id, eventId);
    if (res.pendingApproval) target = `/events/${eventId}?pending_approval=1`;
    else if (res.waitlisted) target = `/events/${eventId}?waitlisted=1`;
    else target = `/pay/${res.paymentId}`;
  } catch (e) {
    target = eventId ? `/events/${eventId}?error=${encodeURIComponent(friendlyError(e))}` : `/e/${token}?error=${encodeURIComponent(friendlyError(e))}`;
  }
  revalidatePath("/", "layout");
  redirect(target);
}

export async function saveTemplateAction(formData: FormData): Promise<void> {
  const { user, active } = await requireManager();
  const parsed = templateSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") || undefined,
    event_id: formData.get("event_id"),
  });
  const eventId = String(formData.get("event_id") ?? "");
  if (!parsed.success) {
    redirect(`/events/${eventId}?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  }
  try {
    await createEventTemplate(user.id, active.org_id, parsed.data.event_id, parsed.data.name, parsed.data.description);
  } catch (e) {
    redirect(`/events/${eventId}?error=${encodeURIComponent(friendlyError(e))}`);
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}?saved_template=1`);
}

export async function deleteTemplateAction(formData: FormData): Promise<void> {
  const { user, active } = await requireManager();
  const templateId = String(formData.get("template_id"));
  await deleteEventTemplate(user.id, active.org_id, templateId);
  revalidatePath("/events/new");
}

export async function saveSettlementReviewAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id") ?? "");
  const parsed = settlementReviewSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    redirect(`/events/${eventId}/settlement?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  }
  let error: string | undefined;
  try {
    await saveSettlementReview(user.id, parsed.data.event_id, parsed.data);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}/settlement${error ? `?error=${encodeURIComponent(error)}` : "?saved=1"}`);
}

export async function finalizeSettlementAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id") ?? "");
  const parsed = settlementCloseSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    redirect(`/events/${eventId}/settlement?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  }
  let error: string | undefined;
  try {
    await finalizeAndCloseSettlement(user.id, parsed.data.event_id, parsed.data);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}/settlement${error ? `?error=${encodeURIComponent(error)}` : "?closed=1"}`);
}
