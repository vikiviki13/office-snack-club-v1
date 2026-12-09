import type { Metadata } from "next";
import { requireManager } from "@/lib/auth";
import { getEvent } from "@/features/events/queries";
import { EventWizard, buildWizardInitial } from "@/features/events/event-wizard";
import { getPaymentSettings } from "@/lib/db/queries";
import { loadOrganizers } from "../../event-defaults";

export const metadata: Metadata = { title: "Edit event" };

export default async function EditEventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, active } = await requireManager();
  const [ev, organizers, paymentSettings] = await Promise.all([
    getEvent(id),
    loadOrganizers(active.org_id),
    getPaymentSettings(active.org_id),
  ]);
  return (
    <EventWizard
      initial={buildWizardInitial(user.id, active.organizations.timezone, ev)}
      organizers={organizers}
      orgUpiId={paymentSettings?.upi_id}
    />
  );
}
