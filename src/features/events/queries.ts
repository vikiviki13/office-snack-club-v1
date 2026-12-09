import { cache } from "react";
import { notFound } from "next/navigation";
import { requireOrgContext } from "@/lib/auth";
import { getEventFor, listExpenses as listExp, listParticipantRows } from "@/lib/db/queries";
import { summarize } from "@/lib/stats";
import type { SnackEvent } from "@/types";

/** Loads an event only if the signed-in user may see it (member of its organization; drafts for managers only). */
export const getEvent = cache(async (id: string): Promise<SnackEvent> => {
  const { user, active } = await requireOrgContext();
  const ev = await getEventFor(user.id, id);
  if (!ev || ev.org_id !== active.org_id) notFound();
  return ev;
});

export async function getEventSummary(event: SnackEvent) {
  const rows = await listParticipantRows(event.id);
  return { rows, summary: summarize(rows, Number(event.contribution_amount), event.complimentary_portions, event.currency) };
}

export const getExpenses = listExp;
