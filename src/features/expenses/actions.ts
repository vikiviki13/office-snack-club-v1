"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireManager } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import { expenseSchema, taskSchema } from "@/lib/validations";
import { uploadValidated, validateUpload } from "@/lib/storage";
import { C, db, getById, newId, nowIso } from "@/lib/db/core";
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
      attachments.push({ path: up.path!, name: file.name.slice(0, 120) });
    }
    await db().collection(C.expenses).doc(id).set({ ...parsed.data, notes: parsed.data.notes ?? null, org_id: active.org_id, created_by: user.id, attachments, created_at: nowIso() });
  } catch (e) {
    return { error: friendlyError(e) };
  }
  revalidatePath("/", "layout");
  return { ok: true, message: "Expense added." };
}

export async function deleteExpenseAction(formData: FormData) {
  const { active } = await requireManager();
  const ref = db().collection(C.expenses).doc(String(formData.get("expense_id")));
  const snap = await ref.get();
  if (snap.exists && snap.data()?.org_id === active.org_id) await ref.delete();
  revalidatePath("/", "layout");
  redirect(`/events/${String(formData.get("event_id"))}/expenses`);
}

export async function addTaskAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { active } = await requireManager();
  const parsed = taskSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: { title: parsed.error.issues[0].message } };
  if (!(await ownEvent(active.org_id, parsed.data.event_id))) return { error: "Event not found." };
  await db().collection(C.prepTasks).doc(newId()).set({ ...parsed.data, quantity: parsed.data.quantity ?? null, org_id: active.org_id, is_done: false, sort_order: Date.now() % 1000000, created_at: nowIso() });
  revalidatePath("/", "layout");
  return { ok: true };
}

async function ownTask(orgId: string, id: string) {
  const ref = db().collection(C.prepTasks).doc(id);
  const snap = await ref.get();
  return snap.exists && snap.data()?.org_id === orgId ? ref : null;
}

export async function toggleTaskAction(formData: FormData) {
  const { active } = await requireManager();
  const ref = await ownTask(active.org_id, String(formData.get("task_id")));
  if (ref) await ref.update({ is_done: formData.get("done") === "true" });
  revalidatePath("/", "layout");
}

export async function deleteTaskAction(formData: FormData) {
  const { active } = await requireManager();
  const ref = await ownTask(active.org_id, String(formData.get("task_id")));
  if (ref) await ref.delete();
  revalidatePath("/", "layout");
}
