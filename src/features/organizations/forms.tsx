"use client";

import { useActionState } from "react";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Flash } from "@/components/shared/common";
import { CopyButton } from "@/components/shared/copy-button";
import { SubmitButton } from "@/components/shared/submit-button";
import { waLink } from "@/lib/whatsapp/links";
import { createInvitationAction, createOrganizationAction } from "./actions";
import type { ActionState } from "@/types";

const initial: ActionState = {};

export function CreateOrgForm() {
  const [state, action] = useActionState(createOrganizationAction, initial);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Flash error={state.error} />
      <Field label="Organization name" htmlFor="name" error={state.fieldErrors?.name}><Input id="name" name="name" placeholder="e.g. Acme Pune Office" required /></Field>
      <SubmitButton size="lg" pendingText="Creating…">Create organization</SubmitButton>
    </form>
  );
}

export function InviteForm({ canInviteAdmins }: { canInviteAdmins: boolean }) {
  const [state, action] = useActionState(createInvitationAction, initial);
  const link = state.data?.link;
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <Flash error={state.error} message={state.ok ? state.message : undefined} />
      <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
        <Field label="Email (optional)" htmlFor="invite-email" error={state.fieldErrors?.email} hint="Lock the link to one email, or leave blank for anyone with the link."><Input id="invite-email" name="email" type="email" placeholder="colleague@company.com" /></Field>
        <Field label="Role" htmlFor="invite-role">
          <Select id="invite-role" name="role" defaultValue="participant">
            <option value="participant">Employee / Participant</option>
            {canInviteAdmins ? <option value="organizer">Event Manager</option> : null}
            {canInviteAdmins ? <option value="finance_manager">Finance Manager</option> : null}
            {canInviteAdmins ? <option value="payment_verifier">Payment Verifier</option> : null}
            {canInviteAdmins ? <option value="food_coordinator">Food Coordinator</option> : null}
            {canInviteAdmins ? <option value="preparation_team">Preparation Team</option> : null}
            {canInviteAdmins ? <option value="admin">Organization Admin</option> : null}
          </Select>
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton pendingText="Creating link…">Create invitation link</SubmitButton>
        {link ? (
          <>
            <CopyButton value={link} />
            <a className="inline-flex min-h-9 items-center rounded-xl border border-border px-3 text-[13px] font-semibold hover:bg-muted" href={waLink(`Join our Office Snack Club 🥘\n${link}`)} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
          </>
        ) : null}
      </div>
      {link ? <p className="break-all rounded-lg bg-muted p-2 text-xs">{link}</p> : null}
    </form>
  );
}
