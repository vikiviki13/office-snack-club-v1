"use client";

import { useActionState, useState } from "react";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Flash } from "@/components/shared/common";
import { SubmitButton } from "@/components/shared/submit-button";
import { addTaskAction } from "@/features/expenses/actions";
import type { ActionState } from "@/types";

export function AddTaskForm({ eventId }: { eventId: string }) {
  const [state, action] = useActionState(addTaskAction, {} as ActionState);
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-[130px_1fr_130px_auto] sm:items-end" noValidate>
      <input type="hidden" name="event_id" value={eventId} />
      <Field label="Type" htmlFor="kind"><Select id="kind" name="kind"><option value="ingredient">Ingredient</option><option value="task">Task</option></Select></Field>
      <Field label="Item" htmlFor="title" error={state.fieldErrors?.title}><Input id="title" name="title" placeholder="Onions" required /></Field>
      <Field label="Quantity" htmlFor="quantity"><Input id="quantity" name="quantity" placeholder="3 kg" /></Field>
      <SubmitButton pendingText="Adding…">Add</SubmitButton>
      {state.error ? <div className="sm:col-span-4"><Flash error={state.error} /></div> : null}
    </form>
  );
}

/** Pure calculator for planning shopping quantities. Nothing is saved. */
export function PortionCalculator({ portions }: { portions: number }) {
  const [per, setPer] = useState("50");
  const [unit, setUnit] = useState("g");
  const n = Number(per);
  const total = Number.isFinite(n) && n > 0 ? n * portions : 0;
  const display = unit === "g" && total >= 1000 ? `${(total / 1000).toFixed(2).replace(/\.?0+$/, "")} kg` : unit === "ml" && total >= 1000 ? `${(total / 1000).toFixed(2).replace(/\.?0+$/, "")} L` : `${total} ${unit}`;
  return (
    <div className="grid gap-2 sm:grid-cols-[1fr_120px_1fr] sm:items-end">
      <Field label="Per portion" htmlFor="per"><Input id="per" type="number" inputMode="decimal" min="0" value={per} onChange={(e) => setPer(e.target.value)} /></Field>
      <Field label="Unit" htmlFor="unit"><Select id="unit" value={unit} onChange={(e) => setUnit(e.target.value)}><option>g</option><option>ml</option><option>pcs</option></Select></Field>
      <p className="rounded-xl bg-primary-soft px-3 py-2.5 text-sm" aria-live="polite">For <strong>{portions}</strong> portions: <strong>{display}</strong></p>
    </div>
  );
}
