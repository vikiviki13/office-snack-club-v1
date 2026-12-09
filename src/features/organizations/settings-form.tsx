"use client";

import { useActionState } from "react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Flash } from "@/components/shared/common";
import { SubmitButton } from "@/components/shared/submit-button";
import { updateOrganizationTimezoneAction } from "./actions";
import type { ActionState } from "@/types";

export function OrganizationTimezoneForm({ timezone }: { timezone: string }) {
  const [state, action] = useActionState(updateOrganizationTimezoneAction, {} as ActionState);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
      <div className="sm:col-span-2"><Flash error={state.error} message={state.ok ? state.message : undefined} /></div>
      <Field label="IANA timezone" htmlFor="timezone" error={state.fieldErrors?.timezone} hint="Used for event dates, deadlines, and dashboard grouping."><Input id="timezone" name="timezone" defaultValue={timezone} autoComplete="off" placeholder="Asia/Kolkata" required /></Field>
      <SubmitButton pendingText="Saving…">Save timezone</SubmitButton>
    </form>
  );
}
