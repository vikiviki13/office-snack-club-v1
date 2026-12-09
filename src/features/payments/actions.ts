"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireContext, requireManager } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import {
  paymentSettingsSchema,
  refundCompleteSchema,
  refundFailSchema,
  refundRequestSchema,
  rejectSchema,
  resubmitRequestSchema,
  submitPaymentSchema,
} from "@/lib/validations";
import { deleteStorageObject, uploadValidated, validateUpload } from "@/lib/storage";
import { rateLimit } from "@/lib/utils/rate-limit";
import { C, db, getById } from "@/lib/db/core";
import {
  approveRefund,
  assertManager,
  completeRefund,
  failRefund,
  processRefund,
  refundPayment,
  rejectPayment,
  rejectRefund,
  requestRefund,
  submitPayment,
  verifyPayment,
  writeAudit,
} from "@/lib/db/ops";
import type { ActionState, Payment, PaymentSettings } from "@/types";

export async function submitPaymentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireContext();
  const parsed = submitPaymentSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const fe: Record<string, string> = {};
    for (const issue of parsed.error.issues) fe[String(issue.path[0] ?? "txn_ref")] ??= issue.message;
    return { fieldErrors: fe, error: fe.payment_id };
  }
  if (!rateLimit(`pay-submit:${user.id}`, 10, 10 * 60_000).ok) return { error: "Too many attempts. Wait a few minutes." };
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
  try {
    await run(user.id, String(formData.get("payment_id")));
  } catch (e) {
    error = friendlyError(e);
  }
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
  return managerPaymentAction(formData, (actor, id) => rejectPayment(actor, id, parsed.data.reason, false));
}

export async function requestResubmissionAction(formData: FormData): Promise<void> {
  const eventId = String(formData.get("event_id"));
  const parsed = resubmitRequestSchema.safeParse({ payment_id: formData.get("payment_id"), reason: formData.get("reason") });
  if (!parsed.success) redirect(`/events/${eventId}/payments?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  return managerPaymentAction(formData, (actor, id) => rejectPayment(actor, id, parsed.data.reason, true));
}

export async function requestRefundAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id"));
  const parsed = refundRequestSchema.safeParse({
    payment_id: formData.get("payment_id"),
    amount: formData.get("amount"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) redirect(`/events/${eventId}/payments?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  let error: string | undefined;
  try {
    await requestRefund(user.id, parsed.data.payment_id, parsed.data.amount, parsed.data.reason);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}/payments${error ? `?error=${encodeURIComponent(error)}` : ""}`);
}

export async function approveRefundAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id") ?? "");
  let error: string | undefined;
  try {
    await approveRefund(user.id, String(formData.get("refund_id")));
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  redirect(eventId ? `/events/${eventId}/payments${error ? `?error=${encodeURIComponent(error)}` : ""}` : `/payments${error ? `?error=${encodeURIComponent(error)}` : ""}`);
}

export async function rejectRefundAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id") ?? "");
  const parsed = refundFailSchema.safeParse({ refund_id: formData.get("refund_id"), reason: formData.get("reason") });
  const target = eventId ? `/events/${eventId}/payments` : "/payments";
  if (!parsed.success) redirect(`${target}?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  let error: string | undefined;
  try {
    await rejectRefund(user.id, parsed.data.refund_id, parsed.data.reason);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  redirect(`${target}${error ? `?error=${encodeURIComponent(error)}` : ""}`);
}

export async function processRefundAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id") ?? "");
  const target = eventId ? `/events/${eventId}/payments` : "/payments";
  let error: string | undefined;
  try {
    await processRefund(user.id, String(formData.get("refund_id")));
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  redirect(`${target}${error ? `?error=${encodeURIComponent(error)}` : ""}`);
}

export async function completeRefundAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id") ?? "");
  const target = eventId ? `/events/${eventId}/payments` : "/payments";
  const parsed = refundCompleteSchema.safeParse({
    refund_id: formData.get("refund_id"),
    refund_reference: formData.get("refund_reference"),
  });
  if (!parsed.success) redirect(`${target}?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  let error: string | undefined;
  try {
    await completeRefund(user.id, parsed.data.refund_id, parsed.data.refund_reference);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  redirect(`${target}${error ? `?error=${encodeURIComponent(error)}` : ""}`);
}

export async function failRefundAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id") ?? "");
  const target = eventId ? `/events/${eventId}/payments` : "/payments";
  const parsed = refundFailSchema.safeParse({ refund_id: formData.get("refund_id"), reason: formData.get("reason") });
  if (!parsed.success) redirect(`${target}?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  let error: string | undefined;
  try {
    await failRefund(user.id, parsed.data.refund_id, parsed.data.reason);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  redirect(`${target}${error ? `?error=${encodeURIComponent(error)}` : ""}`);
}

export async function savePaymentSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, active } = await requireManager();
  try {
    await assertManager(active.org_id, user.id, true);
  } catch (e) {
    return { error: friendlyError(e) };
  }

  const parsed = paymentSettingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: { [String(parsed.error.issues[0].path[0])]: parsed.error.issues[0].message } };

  const qr = formData.get("qr_image");
  const qrFile = qr instanceof File && qr.size > 0 ? qr : null;
  const qrErr = validateUpload(qrFile, { imagesOnly: true });
  if (qrErr) return { fieldErrors: { qr_image: qrErr } };

  const prev = await getById<PaymentSettings>(C.paymentSettings, active.org_id);
  const patch: Record<string, unknown> = { org_id: active.org_id, ...parsed.data, instructions: parsed.data.instructions ?? null };
  if (qrFile) {
    const up = await uploadValidated(`payment-qr/${active.org_id}`, qrFile);
    if (up.error) return { error: up.error };
    patch.qr_image_path = up.path;
    if (prev?.qr_image_path && prev.qr_image_path !== up.path) {
      await deleteStorageObject(prev.qr_image_path);
    }
  }

  const b = db().batch();
  b.set(db().collection(C.paymentSettings).doc(active.org_id), patch, { merge: true });
  writeAudit(b, {
    orgId: active.org_id,
    actorId: user.id,
    action: "payment_settings.updated",
    entityType: "payment_settings",
    entityId: active.org_id,
    previousState: prev ? { upi_id: prev.upi_id, preferred_method: prev.preferred_method } : null,
    newState: { upi_id: parsed.data.upi_id, preferred_method: parsed.data.preferred_method },
  });
  await b.commit();

  revalidatePath("/", "layout");
  return { ok: true, message: "Payment settings saved." };
}
