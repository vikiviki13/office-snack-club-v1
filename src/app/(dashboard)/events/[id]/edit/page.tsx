import type { Metadata } from "next";
import { requireManager } from "@/lib/auth";
import { PageHeader } from "@/components/shared/common";
import { Card, CardContent } from "@/components/ui/card";
import { EventForm } from "@/features/events/event-form";
import { getEvent } from "@/features/events/queries";
import { defaultsFor, loadOrganizers } from "../../event-defaults";

export const metadata: Metadata = { title: "Edit event" };

export default async function EditEvent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, active } = await requireManager();
  const [event, organizers] = await Promise.all([getEvent(id), loadOrganizers(active.org_id)]);
  return (
    <>
      <PageHeader title="Edit event" description={`${event.code} · changes apply immediately. Participants keep their payment records.`} />
      <Card><CardContent><EventForm eventId={event.id} currentPhoto={event.dish_photo_path} defaults={defaultsFor(user.id, active.organizations.timezone, event)} organizers={organizers} /></CardContent></Card>
    </>
  );
}
