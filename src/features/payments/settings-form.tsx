"use client";

import { useActionState } from "react";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Flash } from "@/components/shared/common";
import { SubmitButton } from "@/components/shared/submit-button";
import { savePaymentSettingsAction } from "./actions";
import type { ActionState, PaymentSettings } from "@/types";

export function PaymentSettingsForm({ settings }: { settings: PaymentSettings | null }) {
  const [state, action] = useActionState(savePaymentSettingsAction, {} as ActionState);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2" noValidate>
      <div className="sm:col-span-2"><Flash error={state.error} message={state.ok ? state.message : undefined} /></div>
      <Field label="UPI ID" htmlFor="upi_id" error={state.fieldErrors?.upi_id} hint="The account that receives contributions, e.g. name@okbank."><Input id="upi_id" name="upi_id" defaultValue={settings?.upi_id ?? ""} autoComplete="off" placeholder="name@okbank" /></Field>
      <Field label="Payee name" htmlFor="payee_name" error={state.fieldErrors?.payee_name} hint="Shown in the UPI app when people pay."><Input id="payee_name" name="payee_name" defaultValue={settings?.payee_name ?? ""} placeholder="Snack Club" /></Field>
      <Field label="Preferred method" htmlFor="preferred_method"><Select id="preferred_method" name="preferred_method" defaultValue={settings?.preferred_method ?? "manual"}><option value="manual">Manual verification</option><option value="automated">Automated (provider webhook)</option></Select></Field>
      <Field label="Your own QR image (optional)" htmlFor="qr_image" error={state.fieldErrors?.qr_image} hint="Uploaded privately for members. The app also generates a QR for every payment."><Input id="qr_image" name="qr_image" type="file" accept="image/jpeg,image/png,image/webp" className="py-2" /></Field>
      <Field label="Payment instructions" htmlFor="instructions" error={state.fieldErrors?.instructions} className="sm:col-span-2"><Textarea id="instructions" name="instructions" rows={2} defaultValue={settings?.instructions ?? ""} placeholder="Pay before 4 PM and add the reference in the note." /></Field>
      <div className="sm:col-span-2"><SubmitButton pendingText="Saving…">Save payment settings</SubmitButton></div>
    </form>
  );
}
