"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireManager } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import { DomainError } from "@/lib/db/errors";
import { expenseSchema, taskSchema } from "@/lib/validations";
import { sanitizeFileName, uploadValidated, validateUpload } from "@/lib/storage";
import { C, db, getById, membershipId, newId, nowIso } from "@/lib/db/core";
import { assertManagerInTransaction } from "@/lib/db/ops";
import type { ActionState, SnackEvent } from "@/types";

async function ownEvent(orgId: string, eventId: string): Promise<SnackEvent | null> {
  const ev = await getById<SnackEvent>(C.events, eventId);
  return ev && ev.org_id === orgId ? ev : null;
}

export async function addExpenseAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, active } = await requireManager();
  const parsed = expenseSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: { [String(parsed.error.issues[0].path[0])]: parsed.error.issues[0].message } };
  if (!(await ownEvent(active.org_id, parsed.data.event_id))) return { error: "Event not found." };
  if (parsed.data.paid_by && !(await getById(C.memberships, membershipId(active.org_id, parsed.data.paid_by)))) return { error: "Paid-by member is not in this organization." };
  const receipt = formData.get("receipt");
  const file = receipt instanceof File && receipt.size > 0 ? receipt : null;
  const err = validateUpload(file);
  if (err) return { fieldErrors: { receipt: err } };
  try {
    const id = newId();
    const attachments: { path: string; name: string }[] = [];
    if (file) {
      const up = await uploadValidated(`receipts/${active.org_id}/${id}`, file);
      if (up.error) return { error: up.error };
      attachments.push({ path: up.path!, name: sanitizeFileName(file.name) });
    }
    const ref = db().collection(C.expenses).doc(id);
    await db().runTransaction(async (tx) => {
      await assertManagerInTransaction(tx, active.org_id, user.id);
      const eventRef = db().collection(C.events).doc(parsed.data.event_id);
      const eventSnap = await tx.get(eventRef);
      if (!eventSnap.exists || eventSnap.data()?.org_id !== active.org_id) throw new DomainError("Event not found in this organization");
      tx.set(ref, { ...parsed.data, notes: parsed.data.notes ?? null, org_id: active.org_id, created_by: user.id, attachments, created_at: nowIso() });
    });
  } catch (e) {
    return { error: friendlyError(e) };
  }
  revalidatePath("/", "layout");
  return { ok: true, message: "Expense added." };
}

export async function deleteExpenseAction(formData: FormData) {
  const { user, active } = await requireManager();
  const eventId = String(formData.get("event_id") ?? "");
  const expenseId = String(formData.get("expense_id") ?? "");
  if (!eventId || !expenseId || !(await ownEvent(active.org_id, eventId))) redirect("/events?error=Event+not+found");
  try {
    await db().runTransaction(async (tx) => {
      await assertManagerInTransaction(tx, active.org_id, user.id);
      const eventRef = db().collection(C.events).doc(eventId);
      const eventSnap = await tx.get(eventRef);
      if (!eventSnap.exists || eventSnap.data()?.org_id !== active.org_id) throw new DomainError("Event not found in this organization");
      const ref = db().collection(C.expenses).doc(expenseId);
      const snap = await tx.get(ref);
      const expense = snap.data();
      if (!snap.exists || expense?.org_id !== active.org_id || expense?.event_id !== eventId) throw new DomainError("Expense not found in this event");
      tx.delete(ref);
    });
  } catch (e) {
    redirect(`/events/${eventId}/expenses?error=${encodeURIComponent(friendlyError(e))}`);
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}/expenses?message=Expense+deleted`);
}

export async function addTaskAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, active } = await requireManager();
  const parsed = taskSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: { title: parsed.error.issues[0].message } };
  if (!(await ownEvent(active.org_id, parsed.data.event_id))) return { error: "Event not found." };
  try {
    await db().runTransaction(async (tx) => {
      await assertManagerInTransaction(tx, active.org_id, user.id);
      const eventRef = db().collection(C.events).doc(parsed.data.event_id);
      const eventSnap = await tx.get(eventRef);
      if (!eventSnap.exists || eventSnap.data()?.org_id !== active.org_id) throw new DomainError("Event not found in this organization");
      tx.set(db().collection(C.prepTasks).doc(newId()), { ...parsed.data, quantity: parsed.data.quantity ?? null, org_id: active.org_id, is_done: false, sort_order: Date.now() % 1000000, created_at: nowIso() });
    });
  } catch (e) {
    return { error: friendlyError(e) };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function toggleTaskAction(formData: FormData) {
  const { user, active } = await requireManager();
  const eventId = String(formData.get("event_id") ?? "");
  const doneValue = String(formData.get("done") ?? "");
  if (!eventId || !["true", "false"].includes(doneValue) || !(await ownEvent(active.org_id, eventId))) redirect("/events?error=Event+not+found");
  try {
    const ref = db().collection(C.prepTasks).doc(String(formData.get("task_id") ?? ""));
    await db().runTransaction(async (tx) => {
      await assertManagerInTransaction(tx, active.org_id, user.id);
      const eventRef = db().collection(C.events).doc(eventId);
      const eventSnap = await tx.get(eventRef);
      if (!eventSnap.exists || eventSnap.data()?.org_id !== active.org_id) throw new DomainError("Event not found in this organization");
      const snap = await tx.get(ref);
      if (!snap.exists || snap.data()?.org_id !== active.org_id || snap.data()?.event_id !== eventId) throw new DomainError("Checklist item not found in this event");
      tx.update(ref, { is_done: doneValue === "true" });
    });
  } catch (e) {
    redirect(`/events/${eventId}/preparation?error=${encodeURIComponent(friendlyError(e))}`);
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}/preparation?message=Checklist+updated`);
}

export async function deleteTaskAction(formData: FormData) {
  const { user, active } = await requireManager();
  const eventId = String(formData.get("event_id") ?? "");
  if (!eventId || !(await ownEvent(active.org_id, eventId))) redirect("/events?error=Event+not+found");
  try {
    const ref = db().collection(C.prepTasks).doc(String(formData.get("task_id") ?? ""));
    await db().runTransaction(async (tx) => {
      await assertManagerInTransaction(tx, active.org_id, user.id);
      const eventRef = db().collection(C.events).doc(eventId);
      const eventSnap = await tx.get(eventRef);
      if (!eventSnap.exists || eventSnap.data()?.org_id !== active.org_id) throw new DomainError("Event not found in this organization");
      const snap = await tx.get(ref);
      if (!snap.exists || snap.data()?.org_id !== active.org_id || snap.data()?.event_id !== eventId) throw new DomainError("Checklist item not found in this event");
      tx.delete(ref);
    });
  } catch (e) {
    redirect(`/events/${eventId}/preparation?error=${encodeURIComponent(friendlyError(e))}`);
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}/preparation?message=Checklist+item+deleted`);
}
