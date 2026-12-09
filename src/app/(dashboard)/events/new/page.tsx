import type { Metadata } from "next";
import { requireManager } from "@/lib/auth";
import { PageHeader } from "@/components/shared/common";
import { EventWizard, buildWizardInitial } from "@/features/events/event-wizard";
import { getPaymentSettings, listEventTemplates } from "@/lib/db/queries";
import { loadOrganizers } from "../event-defaults";

export const metadata: Metadata = { title: "New snack event" };

export default async function NewEventPage() {
  const { user, active } = await requireManager();
  const [organizers, templates, paymentSettings] = await Promise.all([
    loadOrganizers(active.org_id),
    listEventTemplates(active.org_id),
    getPaymentSettings(active.org_id),
  ]);
  const baseInitial = buildWizardInitial(user.id, active.organizations.timezone);
  const defs = active.organizations.event_defaults;
  const initial = {
    ...baseInitial,
    location: defs?.location ?? baseInitial.location,
    contribution_amount: defs?.contribution_amount != null ? String(defs.contribution_amount) : baseInitial.contribution_amount,
    currency: active.organizations.default_currency ?? baseInitial.currency,
    visibility: defs?.visibility ?? baseInitial.visibility,
    requires_approval: defs?.requires_approval ?? baseInitial.requires_approval,
  };
  return (
    <>
      <PageHeader title="Create snack event" description="Follow the guided steps to plan food, budget, participation, and payments." />
      <EventWizard
        initial={initial}
        organizers={organizers}
        templates={templates}
        orgUpiId={paymentSettings?.upi_id}
      />
    </>
  );
}
