import { isoToZonedInput } from "@/lib/utils/format";
import type { EventInput } from "@/lib/validations";
import type { SnackEvent } from "@/types";

export function defaultsFor(userId: string, tz: string, e?: SnackEvent): EventInput {
  if (e) {
    return {
      title: e.title, dish_name: e.dish_name, dish_description: e.dish_description ?? "", event_date: e.event_date,
      contribution_amount: Number(e.contribution_amount), currency: e.currency as EventInput["currency"],
      collection_deadline: isoToZonedInput(e.collection_deadline, tz), serving_time: isoToZonedInput(e.serving_time, tz),
      location: e.location, max_participants: e.max_participants ?? "", organizer_id: e.organizer_id ?? userId,
      description: e.description ?? "", special_instructions: e.special_instructions ?? "", visibility: e.visibility, payment_method: e.payment_method,
    };
  }
  const day = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  return {
    title: "", dish_name: "", dish_description: "", event_date: day, contribution_amount: 30, currency: "INR",
    collection_deadline: `${day}T16:00`, serving_time: `${day}T16:45`, location: "Office Cafeteria", max_participants: "",
    organizer_id: userId, description: "", special_instructions: "", visibility: "organization", payment_method: "manual",
  };
}

export { listOrganizers as loadOrganizers } from "@/lib/db/queries";
