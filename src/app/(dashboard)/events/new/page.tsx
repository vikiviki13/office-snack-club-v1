import type { Metadata } from "next";
import { requireManager } from "@/lib/auth";
import { PageHeader } from "@/components/shared/common";
import { Card, CardContent } from "@/components/ui/card";
import { EventForm } from "@/features/events/event-form";
import { defaultsFor, loadOrganizers } from "../event-defaults";

export const metadata: Metadata = { title: "New event" };

export default async function NewEvent() {
  const { user, active } = await requireManager();
  const organizers = await loadOrganizers(active.org_id);
  return (
    <>
      <PageHeader title="New snack event" description="Saved as a draft. Publish it when you’re ready to collect contributions." />
      <Card><CardContent><EventForm defaults={defaultsFor(user.id, active.organizations.timezone)} organizers={organizers} /></CardContent></Card>
    </>
  );
}
