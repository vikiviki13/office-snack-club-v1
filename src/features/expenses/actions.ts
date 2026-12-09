"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireManager } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import {
  expenseCategorySchema,
  expenseEditSchema,
  expenseRejectSchema,
  expenseSchema,
  reimbursementSchema,
  taskSchema,
} from "@/lib/validations";
import { deleteStorageObject, uploadValidated, validateUpload } from "@/lib/storage";
import { C, db, getById, newId, nowIso } from "@/lib/db/core";
import {
  addExpenseCategory,
  approveExpense,
  createExpenseRecord,
  deleteExpenseCategory,
  editExpenseRecord,
  recordReimbursement,
  rejectExpense,
  submitExpenseForApproval,
  writeAudit,
} from "@/lib/db/ops";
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
    const attachments: { path: string; name: string }[] = [];
    if (file) {
      const tempId = newId();
      const up = await uploadValidated(`receipts/${active.org_id}/${tempId}`, file);
      if (up.error) return { error: up.error };
      attachments.push({ path: up.path!, name: file.name.slice(0, 120) });
    }
    await createExpenseRecord(user.id, active.org_id, {
      ...parsed.data,
      notes: parsed.data.notes ?? null,
      attachments,
      asDraft: formData.get("as_draft") === "on" || formData.get("as_draft") === "true",
    });
  } catch (e) {
    return { error: friendlyError(e) };
  }
  revalidatePath("/", "layout");
  return { ok: true, message: "Expense saved." };
}

export async function editExpenseAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, active } = await requireManager();
  const parsed = expenseEditSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: { [String(parsed.error.issues[0].path[0])]: parsed.error.issues[0].message } };
  try {
    await editExpenseRecord(user.id, active.org_id, parsed.data.expense_id, parsed.data);
  } catch (e) {
    return { error: friendlyError(e) };
  }
  revalidatePath("/", "layout");
  return { ok: true, message: "Expense updated." };
}

export async function submitExpenseAction(formData: FormData): Promise<void> {
  const { user, active } = await requireManager();
  const eventId = String(formData.get("event_id") ?? "");
  const target = eventId ? `/events/${eventId}/expenses` : "/expenses";
  let error: string | undefined;
  try {
    await submitExpenseForApproval(user.id, active.org_id, String(formData.get("expense_id")));
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  if (error) redirect(`${target}?error=${encodeURIComponent(error)}`);
}

export async function approveExpenseAction(formData: FormData): Promise<void> {
  const { user, active } = await requireManager();
  const eventId = String(formData.get("event_id") ?? "");
  const target = eventId ? `/events/${eventId}/expenses` : "/expenses";
  let error: string | undefined;
  try {
    await approveExpense(user.id, active.org_id, String(formData.get("expense_id")));
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  if (error) redirect(`${target}?error=${encodeURIComponent(error)}`);
}

export async function rejectExpenseAction(formData: FormData): Promise<void> {
  const { user, active } = await requireManager();
  const eventId = String(formData.get("event_id") ?? "");
  const target = eventId ? `/events/${eventId}/expenses` : "/expenses";
  const parsed = expenseRejectSchema.safeParse({
    expense_id: formData.get("expense_id"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) redirect(`${target}?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  let error: string | undefined;
  try {
    await rejectExpense(user.id, active.org_id, parsed.data.expense_id, parsed.data.reason);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  if (error) redirect(`${target}?error=${encodeURIComponent(error)}`);
}

export async function recordReimbursementAction(formData: FormData): Promise<void> {
  const { user, active } = await requireManager();
  const eventId = String(formData.get("event_id") ?? "");
  const target = eventId ? `/events/${eventId}/expenses` : "/expenses";
  const parsed = reimbursementSchema.safeParse({
    expense_id: formData.get("expense_id"),
    amount: formData.get("amount"),
    reimbursement_reference: formData.get("reimbursement_reference"),
    reimbursement_date: formData.get("reimbursement_date"),
  });
  if (!parsed.success) redirect(`${target}?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  let error: string | undefined;
  try {
    await recordReimbursement(
      user.id,
      active.org_id,
      parsed.data.expense_id,
      parsed.data.amount,
      parsed.data.reimbursement_reference,
      parsed.data.reimbursement_date,
    );
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  if (error) redirect(`${target}?error=${encodeURIComponent(error)}`);
}

export async function addExpenseCategoryAction(formData: FormData): Promise<void> {
  const { user, active } = await requireManager();
  const parsed = expenseCategorySchema.safeParse({ name: formData.get("name") });
  if (!parsed.success) redirect(`/expenses?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  try {
    await addExpenseCategory(user.id, active.org_id, parsed.data.name);
  } catch (e) {
    redirect(`/expenses?error=${encodeURIComponent(friendlyError(e))}`);
  }
  revalidatePath("/expenses");
}

export async function deleteExpenseCategoryAction(formData: FormData): Promise<void> {
  const { user, active } = await requireManager();
  await deleteExpenseCategory(user.id, active.org_id, String(formData.get("category_id")));
  revalidatePath("/expenses");
}

export async function deleteExpenseAction(formData: FormData) {
  const { user, active } = await requireManager();
  const expenseId = String(formData.get("expense_id"));
  const eventId = String(formData.get("event_id"));
  const ref = db().collection(C.expenses).doc(expenseId);
  const snap = await ref.get();
  if (snap.exists && snap.data()?.org_id === active.org_id) {
    const data = snap.data() as { attachments?: { path: string }[]; amount?: number; description?: string };
    const b = db().batch();
    b.delete(ref);
    writeAudit(b, {
      orgId: active.org_id,
      eventId,
      actorId: user.id,
      action: "expense.deleted",
      entityType: "expense",
      entityId: expenseId,
      previousState: { amount: data.amount, description: data.description },
    });
    await b.commit();
    for (const a of data.attachments ?? []) await deleteStorageObject(a.path);
  }
  revalidatePath("/", "layout");
  redirect(eventId ? `/events/${eventId}/expenses` : "/expenses");
}

export async function addTaskAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { active } = await requireManager();
  const parsed = taskSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: { title: parsed.error.issues[0].message } };
  if (!(await ownEvent(active.org_id, parsed.data.event_id))) return { error: "Event not found." };
  await db().collection(C.prepTasks).doc(newId()).set({
    ...parsed.data,
    quantity: parsed.data.quantity ?? null,
    org_id: active.org_id,
    is_done: false,
    sort_order: Date.now() % 1000000,
    created_at: nowIso(),
  });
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
