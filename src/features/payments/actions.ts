"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireContext, requireManager } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import { paymentSettingsSchema, rejectSchema, submitPaymentSchema } from "@/lib/validations";
import { uploadValidated, validateUpload } from "@/lib/storage";
import { rateLimit } from "@/lib/utils/rate-limit";
import { C, db, getById } from "@/lib/db/core";
import { refundPayment, rejectPayment, submitPayment, verifyPayment } from "@/lib/db/ops";
import type { ActionState, Payment } from "@/types";

export async function submitPaymentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireContext();
  const parsed = submitPaymentSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: { txn_ref: parsed.error.issues[0].message } };
  const limit = await rateLimit(`pay-submit:${user.id}`, 10, 10 * 60_000);
  if (!limit.ok) return { error: limit.unavailable ? "Payment submission is temporarily unavailable." : `Too many attempts. Wait ${limit.retryAfterSec} seconds.` };
  const pay = await getById<Payment>(C.payments, parsed.data.payment_id);
  if (!pay || pay.user_id !== user.id) return { error: "Payment not found." };

  let proofPath: string | null = null;
  const proof = formData.get("proof");
  if (proof instanceof File && proof.size > 0) {
    const err = validateUpload(proof);
    if (err) return { fieldErrors: { proof: err } };
    const up = await uploadValidated(`proofs/${pay.org_id}/${pay.id}`, proof);
    if (up.error) return { error: up.error };
    proofPath = up.path!;
  }
  try {
    const r = await submitPayment(user.id, pay.id, parsed.data.txn_ref, proofPath);
    if (!r.ok) return { fieldErrors: { txn_ref: r.error ?? "This reference cannot be used." } };
  } catch (e) {
    return { error: friendlyError(e) };
  }
  revalidatePath("/", "layout");
  return { ok: true, message: "Submitted. The organizer will confirm your payment." };
}

async function managerPaymentAction(formData: FormData, run: (actor: string, id: string) => Promise<void>): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id"));
  let error: string | undefined;
  try { await run(user.id, String(formData.get("payment_id"))); } catch (e) { error = friendlyError(e); }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}/payments${error ? `?error=${encodeURIComponent(error)}` : ""}`);
}

export async function verifyPaymentAction(formData: FormData): Promise<void> {
  return managerPaymentAction(formData, verifyPayment);
}
export async function refundPaymentAction(formData: FormData): Promise<void> {
  return managerPaymentAction(formData, refundPayment);
}
export async function rejectPaymentAction(formData: FormData): Promise<void> {
  const eventId = String(formData.get("event_id"));
  const parsed = rejectSchema.safeParse({ payment_id: formData.get("payment_id"), reason: formData.get("reason") });
  if (!parsed.success) redirect(`/events/${eventId}/payments?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  return managerPaymentAction(formData, (actor, id) => rejectPayment(actor, id, parsed.data.reason));
}

export async function savePaymentSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { active } = await requireManager();
  const parsed = paymentSettingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: { [String(parsed.error.issues[0].path[0])]: parsed.error.issues[0].message } };
  const qr = formData.get("qr_image");
  const qrFile = qr instanceof File && qr.size > 0 ? qr : null;
  const qrErr = validateUpload(qrFile, { imagesOnly: true });
  if (qrErr) return { fieldErrors: { qr_image: qrErr } };
  const patch: Record<string, unknown> = { org_id: active.org_id, ...parsed.data, instructions: parsed.data.instructions ?? null };
  if (qrFile) {
    const up = await uploadValidated(`payment-qr/${active.org_id}`, qrFile);
    if (up.error) return { error: up.error };
    patch.qr_image_path = up.path;
  }
  try {
    const ref = db().collection(C.paymentSettings).doc(active.org_id);
    await ref.set(patch, { merge: true });
  } catch (e) {
    return { error: friendlyError(e) };
  }
  revalidatePath("/", "layout");
  return { ok: true, message: "Payment settings saved." };
}
