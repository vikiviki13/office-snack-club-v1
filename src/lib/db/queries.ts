import "server-only";
import { C, byDateDesc, db, getById, getManyByIds, listWhere } from "./core";
import { isSuperAdmin, getRole } from "./ops";
import { round2 } from "@/lib/stats";
import type { ParticipantRow } from "@/lib/stats";
import type {
  AuditLogEntry,
  EventSettlement,
  EventTemplate,
  Expense,
  ExpenseCategoryRecord,
  IngredientRecord,
  Membership,
  NotificationRow,
  Organization,
  Payment,
  PaymentSettings,
  PrepChecklistItem,
  PrepTask,
  Profile,
  PurchaseItem,
  RecipeTemplate,
  RefundRecord,
  SnackEvent,
} from "@/types";

type Ev = SnackEvent;
type Pay = Payment & { id: string };

export async function getProfile(uid: string): Promise<Profile | null> {
  return getById<Profile>(C.users, uid);
}

export async function listMemberships(uid: string): Promise<Membership[]> {
  const ms = await listWhere<{ org_id: string; role: Membership["role"]; created_at: string }>(C.memberships, ["user_id", uid]);
  const orgs = await getManyByIds<Organization>(C.orgs, ms.map((m) => m.org_id));
  return ms
    .map((m) => ({ m, org: orgs.get(m.org_id) }))
    .filter((r): r is typeof r & { org: Organization & { id: string } } => Boolean(r.org))
    .sort((a, b) => a.m.created_at.localeCompare(b.m.created_at))
    .map(({ m, org }) => ({ org_id: m.org_id, role: m.role, organizations: org }));
}

/** Event visible to this user: a member of its organization, and drafts/pending approvals only for managers. */
export async function getEventFor(uid: string, eventId: string): Promise<Ev | null> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) return null;
  if (await isSuperAdmin(uid)) return ev;
  const role = await getRole(ev.org_id, uid);
  if (!role) return null;
  if (["draft", "pending_approval"].includes(ev.status) && role === "participant") return null;
  return ev;
}

export type EventWorkspaceTab = "all" | "draft" | "pending_approval" | "upcoming" | "active" | "completed" | "cancelled" | "archived";

export async function listEvents(orgId: string, manager: boolean, view: "upcoming" | "past" | "all", today: string): Promise<Ev[]> {
  let list = await listWhere<Ev>(C.events, ["org_id", orgId]);
  if (!manager) list = list.filter((e) => !["draft", "pending_approval"].includes(e.status));
  list = list.filter((e) => !e.is_archived);
  if (view === "upcoming") return list.filter((e) => e.event_date >= today && e.status !== "cancelled").sort((a, b) => a.event_date.localeCompare(b.event_date));
  if (view === "past") return list.filter((e) => e.event_date < today);
  return list.sort(byDateDesc("event_date")).slice(0, 100);
}

export async function listWorkspaceEvents(
  orgId: string,
  manager: boolean,
  opts: {
    tab?: EventWorkspaceTab;
    q?: string;
    category?: string;
    sort?: "date_desc" | "date_asc" | "title" | "amount_desc";
    page?: number;
    pageSize?: number;
    today: string;
  },
) {
  let list = await listWhere<Ev>(C.events, ["org_id", orgId]);
  if (!manager) list = list.filter((e) => !["draft", "pending_approval"].includes(e.status));

  const tab = opts.tab ?? "all";
  if (tab === "archived") {
    list = list.filter((e) => Boolean(e.is_archived));
  } else {
    list = list.filter((e) => !e.is_archived);
    if (tab === "draft") list = list.filter((e) => e.status === "draft");
    else if (tab === "pending_approval") list = list.filter((e) => e.status === "pending_approval");
    else if (tab === "upcoming") list = list.filter((e) => e.event_date >= opts.today && !["cancelled", "completed", "closed"].includes(e.status));
    else if (tab === "active") {
      list = list.filter((e) =>
        ["published", "open_for_joining", "collection_closing", "collection_closed", "payment_reconciliation", "food_planning", "preparation_started", "snacks_ready", "distribution_completed", "financial_reconciliation"].includes(e.status),
      );
    } else if (tab === "completed") list = list.filter((e) => ["completed", "closed"].includes(e.status));
    else if (tab === "cancelled") list = list.filter((e) => e.status === "cancelled");
  }

  const q = (opts.q ?? "").trim().toLowerCase();
  if (q) {
    list = list.filter((e) => `${e.title} ${e.dish_name} ${e.code} ${e.location}`.toLowerCase().includes(q));
  }
  if (opts.category && opts.category !== "all") {
    list = list.filter((e) => (e.category ?? "snacks") === opts.category);
  }

  const sort = opts.sort ?? "date_desc";
  list.sort((a, b) => {
    if (sort === "date_asc") return a.event_date.localeCompare(b.event_date);
    if (sort === "title") return a.dish_name.localeCompare(b.dish_name);
    if (sort === "amount_desc") return Number(b.contribution_amount) - Number(a.contribution_amount);
    return b.event_date.localeCompare(a.event_date) || b.created_at.localeCompare(a.created_at);
  });

  const total = list.length;
  const pageSize = opts.pageSize ?? 12;
  const page = Math.max(1, opts.page ?? 1);
  const items = list.slice((page - 1) * pageSize, page * pageSize);

  // Hydrate participant & collection counts for visible page
  const eventIds = new Set(items.map((e) => e.id));
  const [parts, pays] = eventIds.size
    ? await Promise.all([
        listWhere<{ event_id: string; status: string }>(C.participants, ["org_id", orgId]),
        listWhere<Pay>(C.payments, ["org_id", orgId]),
      ])
    : [[], []];

  const enriched = items.map((ev) => {
    const evParts = parts.filter((p) => p.event_id === ev.id && p.status === "joined");
    const evPaid = pays.filter((p) => p.event_id === ev.id && p.status === "paid");
    return {
      event: ev,
      joined: evParts.length,
      paid: evPaid.length,
      collected: round2(evPaid.reduce((s, p) => s + Number(p.amount), 0)),
    };
  });

  return { items: enriched, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function listEventTemplates(orgId: string): Promise<EventTemplate[]> {
  const list = await listWhere<EventTemplate>(C.templates, ["org_id", orgId]);
  return list.sort(byDateDesc("created_at"));
}

export async function listParticipantRows(eventId: string): Promise<ParticipantRow[]> {
  const [parts, pays] = await Promise.all([
    listWhere<{
      user_id: string;
      status: ParticipantRow["status"];
      joined_at: string;
      payment_id: string;
      waitlist_position?: number | null;
      offer_expires_at?: string | null;
      dietary_preference?: ParticipantRow["dietary_preference"];
      dietary_notes?: string | null;
      allergies?: string | null;
      attendance_status?: ParticipantRow["attendance_status"];
      checked_in_at?: string | null;
      checked_in_by?: string | null;
      attendance_history?: ParticipantRow["attendance_history"];
      distribution_status?: ParticipantRow["distribution_status"];
      distributed_at?: string | null;
      distributed_by?: string | null;
      allocated_portions?: number;
    }>(C.participants, ["event_id", eventId]),
    listWhere<Pay>(C.payments, ["event_id", eventId]),
  ]);
  const payById = new Map(pays.map((p) => [p.id, p]));
  const users = await getManyByIds<Profile>(C.users, parts.map((p) => p.user_id));

  const rows = parts.map((p) => {
    const u = users.get(p.user_id);
    const pay = payById.get(p.payment_id);
    return {
      id: p.id,
      user_id: p.user_id,
      status: p.status,
      joined_at: p.joined_at,
      waitlist_position: p.waitlist_position ?? null,
      offer_expires_at: p.offer_expires_at ?? null,
      dietary_preference: p.dietary_preference ?? null,
      dietary_notes: p.dietary_notes ?? null,
      allergies: p.allergies ?? null,
      attendance_status: p.attendance_status ?? "not_checked_in",
      checked_in_at: p.checked_in_at ?? null,
      checked_in_by: p.checked_in_by ?? null,
      attendance_history: p.attendance_history ?? [],
      distribution_status: p.distribution_status ?? "pending",
      distributed_at: p.distributed_at ?? null,
      distributed_by: p.distributed_by ?? null,
      allocated_portions: p.allocated_portions ?? 1,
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
    } satisfies ParticipantRow;
  });
  return rows.sort((a, b) => a.joined_at.localeCompare(b.joined_at));
}

export async function myPaymentForEvent(uid: string, eventId: string): Promise<{ id: string; status: Payment["status"]; reference: string; joined: boolean } | null> {
  const part = await getById<{ status: string; payment_id: string }>(C.participants, `${eventId}_${uid}`);
  if (!part) return null;
  const pay = await getById<Pay>(C.payments, part.payment_id);
  return pay ? { id: pay.id, status: pay.status, reference: pay.reference, joined: part.status === "joined" || part.status === "waitlisted" } : null;
}

export async function listEventLogs(eventId: string, limit = 12): Promise<AuditLogEntry[]> {
  const logs = await listWhere<AuditLogEntry>(C.activity, ["event_id", eventId]);
  return logs.sort(byDateDesc("created_at")).slice(0, limit);
}

export async function countDuplicateAttempts(eventId: string): Promise<number> {
  return (await listWhere(C.activity, ["event_id", eventId], ["action", "payment.duplicate_attempt"])).length;
}

export async function listExpenses(eventId: string): Promise<(Expense & { attachments?: { path: string; name: string }[] })[]> {
  const list = await listWhere<Expense & { attachments?: { path: string; name: string }[] }>(C.expenses, ["event_id", eventId]);
  return list.sort(byDateDesc("purchase_date"));
}

export async function listOrgExpenses(orgId: string) {
  const list = (await listWhere<Expense>(C.expenses, ["org_id", orgId])).sort(byDateDesc("purchase_date"));
  const userIds = [
    ...list.map((x) => x.paid_by).filter((id): id is string => Boolean(id)),
    ...list.map((x) => x.created_by).filter((id): id is string => Boolean(id)),
  ];
  const [users, events] = await Promise.all([
    getManyByIds<Profile>(C.users, userIds),
    getManyByIds<Ev>(C.events, list.map((x) => x.event_id)),
  ]);
  return list.map((x) => ({
    ...x,
    event: events.get(x.event_id) ?? null,
    paidByName: x.paid_by ? users.get(x.paid_by)?.full_name ?? "Member" : null,
    createdByName: x.created_by ? users.get(x.created_by)?.full_name ?? "Organizer" : null,
  }));
}

export async function listExpenseCategories(orgId: string): Promise<ExpenseCategoryRecord[]> {
  const custom = await listWhere<ExpenseCategoryRecord>(C.expenseCategories, ["org_id", orgId]);
  if (custom.length > 0) return custom.sort((a, b) => a.name.localeCompare(b.name));
  return [
    { id: "def-ingredients", org_id: orgId, name: "Ingredients", slug: "ingredients", created_at: "" },
    { id: "def-groceries", org_id: orgId, name: "Groceries", slug: "groceries", created_at: "" },
    { id: "def-beverages", org_id: orgId, name: "Beverages", slug: "beverages", created_at: "" },
    { id: "def-transportation", org_id: orgId, name: "Transportation", slug: "transportation", created_at: "" },
    { id: "def-packaging", org_id: orgId, name: "Packaging", slug: "packaging", created_at: "" },
    { id: "def-equipment", org_id: orgId, name: "Equipment", slug: "equipment", created_at: "" },
    { id: "def-venue", org_id: orgId, name: "Venue", slug: "venue", created_at: "" },
    { id: "def-other", org_id: orgId, name: "Miscellaneous", slug: "other", created_at: "" },
  ];
}

export async function listPrepTasks(eventId: string): Promise<PrepTask[]> {
  const list = await listWhere<PrepTask>(C.prepTasks, ["event_id", eventId]);
  return list.sort((a, b) => a.kind.localeCompare(b.kind) || a.sort_order - b.sort_order);
}

export async function listIngredients(orgId: string): Promise<IngredientRecord[]> {
  const list = await listWhere<IngredientRecord>(C.ingredients, ["org_id", orgId]);
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

export async function listRecipes(orgId: string): Promise<RecipeTemplate[]> {
  const list = await listWhere<RecipeTemplate>(C.recipes, ["org_id", orgId]);
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

export async function listPurchaseItems(eventId: string): Promise<PurchaseItem[]> {
  const list = await listWhere<PurchaseItem>(C.purchaseItems, ["event_id", eventId]);
  return list.sort((a, b) => a.ingredient_name.localeCompare(b.ingredient_name));
}

export async function listPrepChecklists(eventId: string): Promise<PrepChecklistItem[]> {
  const list = await listWhere<PrepChecklistItem>(C.prepChecklists, ["event_id", eventId]);
  return list.sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title));
}

export async function listEventSettlements(eventId: string): Promise<EventSettlement[]> {
  const list = await listWhere<EventSettlement>(C.settlements, ["event_id", eventId]);
  return list.sort((a, b) => b.version - a.version);
}

export async function listOrganizers(orgId: string): Promise<{ id: string; name: string }[]> {
  const ms = await listWhere<{ user_id: string; role: string }>(C.memberships, ["org_id", orgId]);
  const managers = ms.filter((m) => m.role !== "participant");
  const users = await getManyByIds<Profile>(C.users, managers.map((m) => m.user_id));
  return managers.map((m) => {
    const u = users.get(m.user_id);
    return { id: m.user_id, name: u?.full_name || u?.email || "Organizer" };
  });
}

export async function listMembers(orgId: string) {
  const ms = await listWhere<{ user_id: string; role: Membership["role"]; created_at: string }>(C.memberships, ["org_id", orgId]);
  const users = await getManyByIds<Profile>(C.users, ms.map((m) => m.user_id));
  return ms
    .map((m) => ({ id: m.id, user_id: m.user_id, role: m.role, created_at: m.created_at, profile: users.get(m.user_id) ?? null }))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export async function listPendingInvitations(orgId: string) {
  const list = await listWhere<{ email: string | null; role: string; expires_at: string; accepted_at: string | null; created_at: string }>(C.invitations, ["org_id", orgId]);
  return list.filter((i) => !i.accepted_at).sort(byDateDesc("created_at"));
}

export async function getPaymentSettings(orgId: string): Promise<PaymentSettings | null> {
  return getById<PaymentSettings>(C.paymentSettings, orgId);
}

export async function getPaymentFor(uid: string, paymentId: string) {
  const pay = await getById<Pay>(C.payments, paymentId);
  if (!pay) return null;
  const mine = pay.user_id === uid;
  if (!mine && !(await isSuperAdmin(uid))) {
    const role = await getRole(pay.org_id, uid);
    if (!role || role === "participant") return null;
  }
  const [ev, payer] = await Promise.all([getById<Ev>(C.events, pay.event_id), getById<Profile>(C.users, pay.user_id)]);
  return ev ? { pay, ev, payerName: payer?.full_name || "Participant", mine } : null;
}

export async function listMyPayments(uid: string, orgId: string) {
  const pays = (await listWhere<Pay>(C.payments, ["user_id", uid], ["org_id", orgId])).sort(byDateDesc("created_at"));
  const events = await getManyByIds<Ev>(C.events, pays.map((p) => p.event_id));
  return pays.map((p) => ({ ...p, event: events.get(p.event_id) ?? null }));
}

export async function listOrgPayments(orgId: string) {
  const pays = (await listWhere<Pay>(C.payments, ["org_id", orgId])).sort(byDateDesc("created_at"));
  const [users, events] = await Promise.all([
    getManyByIds<Profile>(C.users, pays.map((p) => p.user_id)),
    getManyByIds<Ev>(C.events, pays.map((p) => p.event_id)),
  ]);
  return pays.map((p) => ({
    ...p,
    payer: users.get(p.user_id) ?? null,
    event: events.get(p.event_id) ?? null,
  }));
}

export async function listOrgRefunds(orgId: string, eventId?: string): Promise<(RefundRecord & { payerName: string })[]> {
  const list = eventId
    ? await listWhere<RefundRecord>(C.refunds, ["org_id", orgId], ["event_id", eventId])
    : await listWhere<RefundRecord>(C.refunds, ["org_id", orgId]);
  const sorted = list.sort(byDateDesc("created_at"));
  const users = await getManyByIds<Profile>(C.users, sorted.map((r) => r.user_id));
  return sorted.map((r) => ({ ...r, payerName: users.get(r.user_id)?.full_name ?? "Participant" }));
}

export async function listNotifications(uid: string, limit = 60): Promise<NotificationRow[]> {
  const list = await listWhere<NotificationRow>(C.notifications, ["user_id", uid]);
  return list.sort(byDateDesc("created_at")).slice(0, limit);
}

export async function countUnread(uid: string): Promise<number> {
  return (await listWhere<{ read_at: string | null }>(C.notifications, ["user_id", uid], ["read_at", null])).length;
}

export interface OrgEventStat {
  event: Ev;
  joined: number;
  paid: number;
  awaiting: number;
  collected: number;
  expenses: number;
  rate: number;
}

export async function loadOrgStats(orgId: string, limit = 12): Promise<OrgEventStat[]> {
  const events = (await listWhere<Ev>(C.events, ["org_id", orgId]))
    .filter((e) => !["draft", "pending_approval"].includes(e.status))
    .sort(byDateDesc("event_date"))
    .slice(0, limit);
  const [parts, pays, exps] = await Promise.all([
    listWhere<{ event_id: string; status: string }>(C.participants, ["org_id", orgId]),
    listWhere<Pay>(C.payments, ["org_id", orgId]),
    listWhere<{ event_id: string; amount: number }>(C.expenses, ["org_id", orgId]),
  ]);
  return events.map((event) => {
    const joined = parts.filter((p) => p.event_id === event.id && p.status === "joined").length;
    const mine = pays.filter((p) => p.event_id === event.id);
    const paid = mine.filter((p) => p.status === "paid");
    return {
      event,
      joined,
      paid: paid.length,
      awaiting: mine.filter((p) => p.status === "awaiting_verification").length,
      collected: round2(paid.reduce((s, p) => s + Number(p.amount), 0)),
      expenses: round2(exps.filter((x) => x.event_id === event.id).reduce((s, x) => s + Number(x.amount), 0)),
      rate: joined ? Math.round((paid.length / joined) * 100) : 0,
    };
  });
}

export async function listRecentPayments(orgId: string, n = 6) {
  const pays = (await listWhere<Pay>(C.payments, ["org_id", orgId])).sort(byDateDesc("created_at")).slice(0, n);
  const [profileById, eventById] = await Promise.all([
    getManyByIds<Profile>(C.users, pays.map((p) => p.user_id)),
    getManyByIds<Ev>(C.events, pays.map((p) => p.event_id)),
  ]);
  return pays.map((p) => ({ ...p, payer: profileById.get(p.user_id)?.full_name ?? "", dish: eventById.get(p.event_id)?.dish_name ?? "" }));
}

export async function listRecentActivity(orgId: string, n = 8) {
  const logs = (await listWhere<AuditLogEntry>(C.activity, ["org_id", orgId])).sort(byDateDesc("created_at")).slice(0, n);
  const actorIds = logs.map((l) => l.actor_id).filter((id): id is string => Boolean(id));
  const actorById = await getManyByIds<Profile>(C.users, actorIds);
  return logs.map((l) => ({ ...l, actor: l.actor_id ? actorById.get(l.actor_id)?.full_name ?? "" : "" }));
}

export async function listMonthlyExpenses(orgId: string) {
  return listWhere<{ amount: number; purchase_date: string }>(C.expenses, ["org_id", orgId]);
}

export async function countMembers(orgId: string): Promise<number> {
  return (await listWhere(C.memberships, ["org_id", orgId])).length;
}

export async function listAllOrganizations() {
  const orgs = (await db().collection(C.orgs).get()).docs.map((d) => ({ ...(d.data() as Organization & { created_at: string }), id: d.id }));
  return Promise.all(
    orgs.map(async (o) => ({
      ...o,
      members: (await listWhere(C.memberships, ["org_id", o.id])).length,
      events: (await listWhere(C.events, ["org_id", o.id])).length,
    })),
  );
}
