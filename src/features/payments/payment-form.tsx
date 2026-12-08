"use client";

import { useActionState } from "react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Flash } from "@/components/shared/common";
import { SubmitButton } from "@/components/shared/submit-button";
import { submitPaymentAction } from "./actions";
import type { ActionState } from "@/types";

export function SubmitPaymentForm({ paymentId }: { paymentId: string }) {
  const [state, action] = useActionState(submitPaymentAction, {} as ActionState);
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <input type="hidden" name="payment_id" value={paymentId} />
      <Flash error={state.error} message={state.ok ? state.message : undefined} />
      <Field label="UPI transaction reference" htmlFor="txn_ref" error={state.fieldErrors?.txn_ref} hint="Shown in your UPI app after paying — usually 12 digits (UTR / UPI Ref No.).">
        <Input id="txn_ref" name="txn_ref" inputMode="text" autoComplete="off" autoCapitalize="characters" placeholder="e.g. 402188773311" required />
      </Field>
      <Field label="Payment screenshot (optional)" htmlFor="proof" error={state.fieldErrors?.proof} hint="Helps the organizer check faster. A screenshot alone never marks you as paid.">
        <Input id="proof" name="proof" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="py-2" />
      </Field>
      <SubmitButton size="lg" pendingText="Submitting…">I have paid — submit reference</SubmitButton>
      <p className="text-xs text-muted-foreground">Never share your UPI PIN or OTP with anyone. We will never ask for them.</p>
    </form>
  );
}
