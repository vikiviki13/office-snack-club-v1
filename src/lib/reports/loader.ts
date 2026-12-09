import "server-only";
import { C, getManyByIds, listWhere } from "@/lib/db/core";
import type {
  EventSettlement,
  Expense,
  IngredientRecord,
  Payment,
  PrepChecklistItem,
  PrepTask,
  Profile,
  RefundRecord,
  SnackEvent,
} from "@/types";
import type { ParticipantRow } from "@/lib/stats";
import type { ReportDataset } from "./export";

export async function loadOrgReportDataset(orgId: string): Promise<ReportDataset> {
  const [events, parts, payments, refunds, expenses, ingredients, tasks, checklists, settlements] = await Promise.all([
    listWhere<SnackEvent>(C.events, ["org_id", orgId]),
    listWhere<{
      event_id: string;
      user_id: string;
      status: ParticipantRow["status"];
      joined_at: string;
      payment_id: string;
      dietary_preference?: ParticipantRow["dietary_preference"];
      allergies?: string | null;
      attendance_status?: ParticipantRow["attendance_status"];
      checked_in_at?: string | null;
      distribution_status?: ParticipantRow["distribution_status"];
    }>(C.participants, ["org_id", orgId]),
    listWhere<Payment & { id: string }>(C.payments, ["org_id", orgId]),
    listWhere<RefundRecord>(C.refunds, ["org_id", orgId]),
    listWhere<Expense>(C.expenses, ["org_id", orgId]),
    listWhere<IngredientRecord>(C.ingredients, ["org_id", orgId]),
    listWhere<PrepTask & { event_id: string }>(C.prepTasks, ["org_id", orgId]),
    listWhere<PrepChecklistItem>(C.prepChecklists, ["org_id", orgId]),
    listWhere<EventSettlement>(C.settlements, ["org_id", orgId]),
  ]);

  const userIds = [
    ...parts.map((p) => p.user_id),
    ...payments.map((p) => p.user_id),
    ...expenses.map((x) => x.paid_by).filter((id): id is string => Boolean(id)),
  ];
  const usersById = await getManyByIds<Profile>(C.users, userIds);
  const payById = new Map(payments.map((p) => [p.id, p]));

  const participantsByEvent = new Map<string, ParticipantRow[]>();
  for (const p of parts) {
    const u = usersById.get(p.user_id);
    const pay = payById.get(p.payment_id);
    const row: ParticipantRow = {
      id: p.id,
      user_id: p.user_id,
      status: p.status,
      joined_at: p.joined_at,
      dietary_preference: p.dietary_preference ?? null,
      allergies: p.allergies ?? null,
      attendance_status: p.attendance_status ?? "not_checked_in",
      checked_in_at: p.checked_in_at ?? null,
      distribution_status: p.distribution_status ?? "pending",
      profiles: u
        ? {
            full_name: u.full_name,
            email: u.email,
            phone: u.phone ?? null,
            employee_id: u.employee_id ?? null,
            department: u.department ?? null,
          }
        : null,
      payment: pay
        ? {
            id: pay.id,
            status: pay.status,
            amount: pay.amount,
            reference: pay.reference,
            upi_txn_ref: pay.upi_txn_ref,
            proof_path: pay.proof_path,
            rejection_reason: pay.rejection_reason,
            submitted_at: pay.submitted_at,
            is_demo: pay.is_demo,
          }
        : null,
    };
    participantsByEvent.set(p.event_id, [...(participantsByEvent.get(p.event_id) ?? []), row]);
  }

  return {
    events: events.sort((a, b) => b.event_date.localeCompare(a.event_date)),
    participantsByEvent,
    payments,
    refunds,
    expenses,
    ingredients,
    tasks,
    checklists,
    settlements,
    usersById,
  };
}
