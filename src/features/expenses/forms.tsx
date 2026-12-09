"use client";

import { useActionState, useRef, useEffect } from "react";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Flash } from "@/components/shared/common";
import { SubmitButton } from "@/components/shared/submit-button";
import { addExpenseAction, editExpenseAction } from "./actions";
import type { ActionState } from "@/types";

export const EXPENSE_CATEGORIES: Record<string, string> = {
  ingredients: "Ingredients",
  groceries: "Groceries",
  beverages: "Beverages",
  transportation: "Transportation",
  packaging: "Packaging",
  equipment: "Equipment",
  venue: "Venue",
  oil_gas: "Oil and gas",
  delivery: "Delivery",
  other: "Miscellaneous",
};

export function AddExpenseForm({
  eventId,
  events,
  categories,
  people,
  today,
}: {
  eventId?: string;
  events?: { id: string; label: string }[];
  categories?: { slug: string; name: string }[];
  people: { id: string; name: string }[];
  today: string;
}) {
  const [state, action] = useActionState(addExpenseAction, {} as ActionState);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);

  const catOptions = categories?.length
    ? categories.map((c) => [c.slug, c.name] as const)
    : Object.entries(EXPENSE_CATEGORIES);

  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2" noValidate>
      {eventId ? (
        <input type="hidden" name="event_id" value={eventId} />
      ) : (
        <Field label="Event" htmlFor="event_id" className="sm:col-span-2">
          <Select id="event_id" name="event_id" required>
            {(events ?? []).map((ev) => (
              <option key={ev.id} value={ev.id}>{ev.label}</option>
            ))}
          </Select>
        </Field>
      )}
      <div className="sm:col-span-2">
        <Flash error={state.error} message={state.ok ? state.message : undefined} />
      </div>
      <Field label="Category" htmlFor="category">
        <Select id="category" name="category">
          {catOptions.map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
      </Field>
      <Field label="Amount" htmlFor="amount" error={state.fieldErrors?.amount}>
        <Input id="amount" name="amount" type="number" step="0.01" min="0" inputMode="decimal" required />
      </Field>
      <Field label="Description" htmlFor="description" error={state.fieldErrors?.description} className="sm:col-span-2">
        <Input id="description" name="description" placeholder="Gram flour and onions" required />
      </Field>
      <Field label="Transaction date" htmlFor="purchase_date">
        <Input id="purchase_date" name="purchase_date" type="date" defaultValue={today} required />
      </Field>
      <Field label="Payment method" htmlFor="payment_method">
        <Select id="payment_method" name="payment_method" defaultValue="upi">
          <option value="upi">UPI</option>
          <option value="cash">Cash</option>
          <option value="card">Card</option>
          <option value="bank_transfer">Bank transfer</option>
        </Select>
      </Field>
      <Field label="Paid by (for reimbursement)" htmlFor="paid_by">
        <Select id="paid_by" name="paid_by" defaultValue="">
          <option value="">Not specified</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </Select>
      </Field>
      <Field label="Receipt (optional)" htmlFor="receipt" error={state.fieldErrors?.receipt} hint="JPG, PNG, WebP or PDF, up to 4 MB.">
        <Input id="receipt" name="receipt" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="py-2" />
      </Field>
      <Field label="Notes" htmlFor="notes" className="sm:col-span-2">
        <Textarea id="notes" name="notes" rows={1} className="min-h-11" />
      </Field>
      <label className="flex items-center gap-2 text-xs font-semibold sm:col-span-2">
        <input type="checkbox" name="as_draft" className="size-4 accent-[rgb(var(--primary))]" />
        Save as draft (do not submit for approval yet)
      </label>
      <div className="sm:col-span-2">
        <SubmitButton pendingText="Saving…">Save expense</SubmitButton>
      </div>
    </form>
  );
}

export function EditExpenseForm({
  expense,
  categories,
}: {
  expense: {
    id: string;
    category: string;
    description: string;
    amount: number;
    purchase_date: string;
    payment_method?: string;
    notes?: string | null;
  };
  categories?: { slug: string; name: string }[];
}) {
  const [state, action] = useActionState(editExpenseAction, {} as ActionState);
  const catOptions = categories?.length
    ? categories.map((c) => [c.slug, c.name] as const)
    : Object.entries(EXPENSE_CATEGORIES);

  return (
    <details className="rounded-lg border border-border bg-muted/20 px-2.5 py-1.5 text-xs">
      <summary className="cursor-pointer font-semibold text-primary">Edit</summary>
      <form action={action} className="mt-2 grid gap-2 sm:grid-cols-2">
        <input type="hidden" name="expense_id" value={expense.id} />
        <div className="sm:col-span-2">
          <Flash error={state.error} message={state.ok ? state.message : undefined} />
        </div>
        <Select name="category" defaultValue={expense.category} className="min-h-8 text-xs">
          {catOptions.map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
        <Input name="amount" type="number" step="0.01" min="0.01" defaultValue={expense.amount} className="min-h-8 text-xs" required />
        <Input name="description" defaultValue={expense.description} className="min-h-8 text-xs sm:col-span-2" required />
        <Input name="purchase_date" type="date" defaultValue={expense.purchase_date.slice(0, 10)} className="min-h-8 text-xs" required />
        <Select name="payment_method" defaultValue={expense.payment_method ?? "upi"} className="min-h-8 text-xs">
          <option value="upi">UPI</option>
          <option value="cash">Cash</option>
          <option value="card">Card</option>
          <option value="bank_transfer">Bank transfer</option>
        </Select>
        <Input name="notes" defaultValue={expense.notes ?? ""} placeholder="Notes" className="min-h-8 text-xs sm:col-span-2" />
        <div className="sm:col-span-2">
          <SubmitButton size="sm" pendingText="Updating…">Save changes</SubmitButton>
        </div>
      </form>
    </details>
  );
}
