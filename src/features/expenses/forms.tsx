"use client";

import { useActionState, useRef, useEffect } from "react";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Flash } from "@/components/shared/common";
import { SubmitButton } from "@/components/shared/submit-button";
import { addExpenseAction } from "./actions";
import type { ActionState } from "@/types";

export const EXPENSE_CATEGORIES: Record<string, string> = { ingredients: "Ingredients", oil_gas: "Oil and gas", packaging: "Packaging", delivery: "Delivery", equipment: "Equipment", other: "Other" };

export function AddExpenseForm({ eventId, people, today, currency }: { eventId: string; people: { id: string; name: string }[]; today: string; currency: string }) {
  const [state, action] = useActionState(addExpenseAction, {} as ActionState);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2" noValidate>
      <input type="hidden" name="event_id" value={eventId} />
      <div className="sm:col-span-2"><Flash error={state.error} message={state.ok ? state.message : undefined} /></div>
      <Field label="Category" htmlFor="category"><Select id="category" name="category">{Object.entries(EXPENSE_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
      <Field label="Amount" htmlFor="amount" error={state.fieldErrors?.amount}><Input id="amount" name="amount" type="number" step="0.01" min="0" inputMode="decimal" required /></Field>
      <Field label="Currency" htmlFor="currency" error={state.fieldErrors?.currency}><Select id="currency" name="currency" defaultValue={currency}>{["INR", "USD", "EUR", "GBP", "AED"].map((code) => <option key={code} value={code}>{code}</option>)}</Select></Field>
      <Field label="Description" htmlFor="description" error={state.fieldErrors?.description} className="sm:col-span-2"><Input id="description" name="description" placeholder="Gram flour and onions" required /></Field>
      <Field label="Purchase date" htmlFor="purchase_date"><Input id="purchase_date" name="purchase_date" type="date" defaultValue={today} required /></Field>
      <Field label="Paid by" htmlFor="paid_by"><Select id="paid_by" name="paid_by" defaultValue=""><option value="">Not specified</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
      <Field label="Receipt (optional)" htmlFor="receipt" error={state.fieldErrors?.receipt} hint="JPG, PNG, WebP or PDF, up to 4 MB. Stored privately."><Input id="receipt" name="receipt" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="py-2" /></Field>
      <Field label="Notes" htmlFor="notes"><Textarea id="notes" name="notes" rows={1} className="min-h-11" /></Field>
      <div className="sm:col-span-2"><SubmitButton pendingText="Saving…">Add expense</SubmitButton></div>
    </form>
  );
}
