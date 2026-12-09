"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireContext, requireManager, requireOrgContext } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import { eventSchema } from "@/lib/validations";
import { uploadValidated, validateUpload } from "@/lib/storage";
import { isoToZonedInput, zonedInputToIso } from "@/lib/utils/format";
import { addCalendarDays, dateKeyInTimeZone } from "@/lib/utils/org-date";
import { getById } from "@/lib/db/core";
import { C } from "@/lib/db/core";
import { getRole } from "@/lib/db/ops";
import { createEvent, deleteDraftEvent, joinByToken, joinEvent, leaveEvent, removeParticipant, setComplimentary, setEventStatus, setPrepStage, updateEvent, type EventRow } from "@/lib/db/ops";
import type { ActionState, EventStatus, PrepStage, SnackEvent } from "@/types";

function toRow(data: ReturnType<typeof eventSchema.parse>, tz: string): EventRow {
  return {
    title: data.title, dish_name: data.dish_name, dish_description: data.dish_description ?? null, event_date: data.event_date,
    contribution_amount: data.contribution_amount, currency: data.currency,
    collection_deadline: zonedInputToIso(data.collection_deadline, tz), serving_time: zonedInputToIso(data.serving_time, tz),
    location: data.location, max_participants: data.max_participants, organizer_id: data.organizer_id,
    description: data.description ?? null, special_instructions: data.special_instructions ?? null,
    visibility: data.visibility, payment_method: data.payment_method,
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
  if (!organizerRole || organizerRole === "participant") return { fieldErrors: { organizer_id: "Choose an organizer from this organization" } };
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
    } else {
      eventId = await createEvent(user.id, active.org_id, row, photoPath);
    }
  } catch (e) {
    return { error: friendlyError(e) };
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}`);
}

export async function duplicateEventAction(formData: FormData) {
  const { user, active } = await requireManager();
  const sourceId = String(formData.get("event_id") ?? "");
  let id: string;
  try {
    const src = await getById<SnackEvent>(C.events, sourceId);
    if (!src || src.org_id !== active.org_id) throw new Error("Event not found");
    const tz = active.organizations.timezone;
    const day = addCalendarDays(dateKeyInTimeZone(new Date(), tz), 1);
    const shift = (iso: string) => {
      const local = isoToZonedInput(iso, tz);
      return zonedInputToIso(`${day}T${local.slice(11)}`, tz);
    };
    id = await createEvent(user.id, active.org_id, {
      title: src.title, dish_name: src.dish_name, dish_description: src.dish_description, event_date: day, contribution_amount: src.contribution_amount,
      currency: src.currency, collection_deadline: shift(src.collection_deadline), serving_time: shift(src.serving_time), location: src.location,
      max_participants: src.max_participants, organizer_id: src.organizer_id, description: src.description, special_instructions: src.special_instructions,
      visibility: src.visibility, payment_method: src.payment_method,
    }, src.dish_photo_path);
  } catch (e) {
    redirect(`/events/${encodeURIComponent(sourceId)}?error=${encodeURIComponent(friendlyError(e))}`);
  }
  revalidatePath("/", "layout");
  redirect(`/events/${id}/edit`);
}

export async function setEventStatusAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const id = String(formData.get("event_id"));
  let error: string | undefined;
  try { await setEventStatus(user.id, id, String(formData.get("status")) as EventStatus); } catch (e) { error = friendlyError(e); }
  revalidatePath("/", "layout");
  if (error) redirect(`/events/${id}?error=${encodeURIComponent(error)}`);
}

export async function setPrepStageAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const id = String(formData.get("event_id"));
  let error: string | undefined;
  try { await setPrepStage(user.id, id, String(formData.get("stage")) as PrepStage); } catch (e) { error = friendlyError(e); }
  revalidatePath("/", "layout");
  if (error) redirect(`/events/${id}/preparation?error=${encodeURIComponent(error)}`);
}

export async function deleteDraftEventAction(formData: FormData) {
  const { user } = await requireManager();
  const id = String(formData.get("event_id") ?? "");
  try { await deleteDraftEvent(user.id, id); } catch (e) { redirect(`/events/${encodeURIComponent(id)}?error=${encodeURIComponent(friendlyError(e))}`); }
  revalidatePath("/", "layout");
  redirect("/events");
}

export async function setComplimentaryAction(formData: FormData) {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id") ?? "");
  const portions = Number(formData.get("complimentary"));
  if (!Number.isInteger(portions) || portions < 0 || portions > 500) redirect(`/events/${encodeURIComponent(eventId)}/preparation?error=Enter+a+whole+number+from+0+to+500`);
  try { await setComplimentary(user.id, eventId, portions); } catch (e) { redirect(`/events/${encodeURIComponent(eventId)}/preparation?error=${encodeURIComponent(friendlyError(e))}`); }
  revalidatePath("/", "layout");
  redirect(`/events/${encodeURIComponent(eventId)}/preparation?message=Portions+saved`);
}

export async function joinEventAction(formData: FormData): Promise<void> {
  const { user } = await requireOrgContext();
  const id = String(formData.get("event_id"));
  let target = `/events/${id}`;
  try { target = `/pay/${(await joinEvent(user.id, id)).paymentId}`; } catch (e) { target = `/events/${id}?error=${encodeURIComponent(friendlyError(e))}`; }
  revalidatePath("/", "layout");
  redirect(target);
}

export async function leaveEventAction(formData: FormData): Promise<void> {
  const { user } = await requireOrgContext();
  const id = String(formData.get("event_id"));
  let error: string | undefined;
  try { await leaveEvent(user.id, id); } catch (e) { error = friendlyError(e); }
  revalidatePath("/", "layout");
  redirect(error ? `/events/${id}?error=${encodeURIComponent(error)}` : `/events/${id}`);
}

export async function removeParticipantsAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id"));
  let failed = 0;
  for (const id of formData.getAll("participant_id").map(String)) {
    try { await removeParticipant(user.id, id); } catch { failed++; }
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}/participants${failed ? `?error=${encodeURIComponent(`${failed} could not be removed (paid participants need a refund first)`)}` : ""}`);
}

export async function joinByTokenAction(formData: FormData): Promise<void> {
  const { user } = await requireContext();
  const token = String(formData.get("token"));
  let target: string;
  let eventId = "";
  try {
    eventId = await joinByToken(user.id, token);
    target = `/pay/${(await joinEvent(user.id, eventId)).paymentId}`;
  } catch (e) {
    target = eventId ? `/events/${eventId}?error=${encodeURIComponent(friendlyError(e))}` : `/e/${token}?error=${encodeURIComponent(friendlyError(e))}`;
  }
  revalidatePath("/", "layout");
  redirect(target);
}
