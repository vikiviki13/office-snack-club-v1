import "server-only";
import { C, byDateDesc, db, getById, listWhere } from "./core";
import { isSuperAdmin, getRole } from "./ops";
import { sumByCurrency } from "@/lib/stats";
import { classifyEventDate } from "@/lib/utils/org-date";
import type { ParticipantRow } from "@/lib/stats";
import type { Expense, Membership, NotificationRow, Organization, Payment, PaymentSettings, PrepTask, Profile, SnackEvent } from "@/types";

type Ev = SnackEvent;
type Pay = Payment & { id: string };

export async function getProfile(uid: string): Promise<Profile | null> {
  return getById<Profile>(C.users, uid);
}

export async function listMemberships(uid: string): Promise<Membership[]> {
  const ms = await listWhere<{ org_id: string; role: Membership["role"]; created_at: string }>(C.memberships, ["user_id", uid]);
  const rows = await Promise.all(ms.map(async (m) => ({ m, org: await getById<Organization>(C.orgs, m.org_id) })));
  return rows
    .filter((r): r is typeof r & { org: Organization & { id: string } } => Boolean(r.org))
    .sort((a, b) => a.m.created_at.localeCompare(b.m.created_at))
    .map(({ m, org }) => ({ org_id: m.org_id, role: m.role, organizations: org }));
}

/** Event visible to this user: a member of its organization, and drafts only for managers. */
export async function getEventFor(uid: string, eventId: string): Promise<Ev | null> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) return null;
  if (await isSuperAdmin(uid)) return ev;
  const role = await getRole(ev.org_id, uid);
  if (!role) return null;
  if (ev.status === "draft" && role === "participant") return null;
  return ev;
}

export async function listEvents(orgId: string, manager: boolean, view: "upcoming" | "past" | "all", now: Date, timeZone: string): Promise<Ev[]> {
  let list = await listWhere<Ev>(C.events, ["org_id", orgId]);
  if (!manager) list = list.filter((e) => e.status !== "draft");
  if (view === "upcoming") return list.filter((e) => classifyEventDate(e.event_date, now, timeZone) !== "past" && e.status !== "cancelled").sort((a, b) => a.event_date.localeCompare(b.event_date));
  if (view === "past") list = list.filter((e) => classifyEventDate(e.event_date, now, timeZone) === "past");
  return list.sort(byDateDesc("event_date")).slice(0, 100);
}

export async function listParticipantRows(eventId: string): Promise<ParticipantRow[]> {
  const [parts, pays] = await Promise.all([
    listWhere<{ user_id: string; status: "joined" | "cancelled"; joined_at: string; payment_id: string }>(C.participants, ["event_id", eventId]),
    listWhere<Pay>(C.payments, ["event_id", eventId]),
  ]);
  const payById = new Map(pays.map((p) => [p.id, p]));
  const rows = await Promise.all(parts.map(async (p) => {
    const u = await getById<Profile>(C.users, p.user_id);
    const pay = payById.get(p.payment_id);
    return {
      id: p.id, user_id: p.user_id, status: p.status, joined_at: p.joined_at,
      profiles: u ? { full_name: u.full_name, email: u.email, phone: u.phone ?? null } : null,
      payment: pay ? { id: pay.id, status: pay.status, amount: pay.amount, currency: pay.currency, reference: pay.reference, upi_txn_ref: pay.upi_txn_ref, proof_path: pay.proof_path, rejection_reason: pay.rejection_reason, submitted_at: pay.submitted_at, is_demo: pay.is_demo, created_at: pay.created_at, verified_at: pay.verified_at, verification_source: pay.verification_source, provider: pay.provider, provider_transaction_id: pay.provider_transaction_id } : null,
    } satisfies ParticipantRow;
  }));
  return rows.sort((a, b) => a.joined_at.localeCompare(b.joined_at));
}

export async function myPaymentForEvent(uid: string, eventId: string): Promise<{ id: string; status: Payment["status"]; reference: string; joined: boolean } | null> {
  const part = await getById<{ status: string; payment_id: string }>(C.participants, `${eventId}_${uid}`);
  if (!part) return null;
  const pay = await getById<Pay>(C.payments, part.payment_id);
  return pay ? { id: pay.id, status: pay.status, reference: pay.reference, joined: part.status === "joined" } : null;
}

export async function listEventLogs(eventId: string, limit = 12) {
  const logs = (await listWhere<{ action: string; actor_id?: string | null; created_at: string }>(C.activity, ["event_id", eventId])).sort(byDateDesc("created_at")).slice(0, limit);
  const actors = await Promise.all([...new Set(logs.map((l) => l.actor_id).filter((id): id is string => Boolean(id)))].map(async (id) => [id, await getById<Profile>(C.users, id)] as const));
  const actorById = new Map(actors);
  return logs.map((log) => ({ ...log, actor: log.actor_id ? actorById.get(log.actor_id)?.full_name ?? "" : "" }));
}

export async function countDuplicateAttempts(eventId: string): Promise<number> {
  return (await listWhere(C.activity, ["event_id", eventId], ["action", "payment.duplicate_attempt"])).length;
}

export async function listExpenses(eventId: string): Promise<(Expense & { attachments?: { path: string; name: string }[] })[]> {
  const list = await listWhere<Expense & { attachments?: { path: string; name: string }[] }>(C.expenses, ["event_id", eventId]);
  return list.sort(byDateDesc("purchase_date"));
}

export async function listPrepTasks(eventId: string): Promise<PrepTask[]> {
  const list = await listWhere<PrepTask>(C.prepTasks, ["event_id", eventId]);
  return list.sort((a, b) => a.kind.localeCompare(b.kind) || a.sort_order - b.sort_order);
}

export async function listOrganizers(orgId: string): Promise<{ id: string; name: string }[]> {
  const ms = await listWhere<{ user_id: string; role: string }>(C.memberships, ["org_id", orgId]);
  return Promise.all(ms.filter((m) => m.role !== "participant").map(async (m) => {
    const u = await getById<Profile>(C.users, m.user_id);
    return { id: m.user_id, name: u?.full_name || u?.email || "Organizer" };
  }));
}

export async function listMembers(orgId: string) {
  const ms = await listWhere<{ user_id: string; role: Membership["role"]; created_at: string }>(C.memberships, ["org_id", orgId]);
  const rows = await Promise.all(ms.map(async (m) => ({ id: m.id, user_id: m.user_id, role: m.role, created_at: m.created_at, profile: await getById<Profile>(C.users, m.user_id) })));
  return rows.sort((a, b) => a.created_at.localeCompare(b.created_at));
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
  return Promise.all(pays.map(async (p) => ({ ...p, event: await getById<Ev>(C.events, p.event_id) })));
}

export async function listNotifications(uid: string, limit = 60): Promise<NotificationRow[]> {
  const list = await listWhere<NotificationRow>(C.notifications, ["user_id", uid]);
  return list.sort(byDateDesc("created_at")).slice(0, limit);
}

export async function countUnread(uid: string): Promise<number> {
  return (await listWhere<{ read_at: string | null }>(C.notifications, ["user_id", uid], ["read_at", null])).length;
}

export interface OrgEventStat { event: Ev; joined: number; paid: number; awaiting: number; collected: number; collectedByCurrency: Record<string, number>; expenses: number; expensesByCurrency: Record<string, number>; rate: number }

export async function loadOrgStats(orgId: string, limit = 12): Promise<OrgEventStat[]> {
  const events = (await listWhere<Ev>(C.events, ["org_id", orgId])).filter((e) => e.status !== "draft").sort(byDateDesc("event_date")).slice(0, limit);
  const [parts, pays, exps] = await Promise.all([
    listWhere<{ event_id: string; status: string }>(C.participants, ["org_id", orgId]),
    listWhere<Pay>(C.payments, ["org_id", orgId]),
    listWhere<{ event_id: string; amount: number; currency?: string }>(C.expenses, ["org_id", orgId]),
  ]);
  return events.map((event) => {
    const joined = parts.filter((p) => p.event_id === event.id && p.status === "joined").length;
    const mine = pays.filter((p) => p.event_id === event.id);
    const paid = mine.filter((p) => p.status === "paid");
    const collectedByCurrency = sumByCurrency(paid.map((p) => ({ amount: Number(p.amount), currency: p.currency ?? event.currency })));
    // Expenses are recorded against an event and use that event's currency; no conversion is implied.
    const eventExpenses = exps.filter((x) => x.event_id === event.id);
    const expensesByCurrency = sumByCurrency(eventExpenses.map((x) => ({ amount: Number(x.amount), currency: x.currency ?? event.currency })));
    const expenses = expensesByCurrency[event.currency] ?? 0;
    return {
      event, joined, paid: paid.length, awaiting: mine.filter((p) => p.status === "awaiting_verification").length,
      collected: collectedByCurrency[event.currency] ?? 0, collectedByCurrency,
      expenses, expensesByCurrency,
      rate: joined ? Math.round((paid.length / joined) * 100) : 0,
    };
  });
}

export async function listRecentPayments(orgId: string, n = 6) {
  const pays = (await listWhere<Pay>(C.payments, ["org_id", orgId])).sort(byDateDesc("created_at")).slice(0, n);
  const [profiles, events] = await Promise.all([
    Promise.all([...new Set(pays.map((p) => p.user_id))].map(async (id) => [id, await getById<Profile>(C.users, id)] as const)),
    Promise.all([...new Set(pays.map((p) => p.event_id))].map(async (id) => [id, await getById<Ev>(C.events, id)] as const)),
  ]);
  const profileById = new Map(profiles);
  const eventById = new Map(events);
  return pays.map((p) => ({ ...p, payer: profileById.get(p.user_id)?.full_name ?? "", dish: eventById.get(p.event_id)?.dish_name ?? "" }));
}

export async function listPendingPayments(orgId: string, n = 6) {
  const all = (await listWhere<Pay>(C.payments, ["org_id", orgId], ["status", "awaiting_verification"]))
    .sort(byDateDesc("submitted_at"));
  const pays = all.slice(0, n);
  const [profiles, events] = await Promise.all([
    Promise.all([...new Set(pays.map((p) => p.user_id))].map(async (id) => [id, await getById<Profile>(C.users, id)] as const)),
    Promise.all([...new Set(pays.map((p) => p.event_id))].map(async (id) => [id, await getById<Ev>(C.events, id)] as const)),
  ]);
  const profileById = new Map(profiles);
  const eventById = new Map(events);
  return { count: all.length, rows: pays.map((payment) => ({ ...payment, payer: profileById.get(payment.user_id)?.full_name ?? "Participant", event: eventById.get(payment.event_id) })) };
}

export async function listRecentExpenses(orgId: string, n = 5) {
  const [expenses, events] = await Promise.all([
    listWhere<Expense & { created_at?: string; created_by?: string }>(C.expenses, ["org_id", orgId]),
    listWhere<Ev>(C.events, ["org_id", orgId]),
  ]);
  const eventById = new Map(events.map((event) => [event.id, event]));
  const sorted = expenses.sort(byDateDesc("created_at")).slice(0, n);
  const payers = await Promise.all([...new Set(sorted.map((item) => item.paid_by).filter((id): id is string => Boolean(id)))].map(async (id) => [id, await getById<Profile>(C.users, id)] as const));
  const payerById = new Map(payers);
  return sorted.map((expense) => ({
    ...expense,
    currency: expense.currency ?? eventById.get(expense.event_id)?.currency ?? "UNKNOWN",
    eventTitle: eventById.get(expense.event_id)?.dish_name ?? "Event",
    payerName: expense.paid_by ? payerById.get(expense.paid_by)?.full_name ?? "Member" : "Not specified",
  }));
}

export async function listRecentActivity(orgId: string, n = 8) {
  const logs = (await listWhere<{ action: string; actor_id: string | null; created_at: string }>(C.activity, ["org_id", orgId])).sort(byDateDesc("created_at")).slice(0, n);
  const actors = await Promise.all([...new Set(logs.map((l) => l.actor_id).filter((id): id is string => Boolean(id)))].map(async (id) => [id, await getById<Profile>(C.users, id)] as const));
  const actorById = new Map(actors);
  return logs.map((l) => ({ ...l, actor: l.actor_id ? actorById.get(l.actor_id)?.full_name ?? "" : "" }));
}

export async function listMonthlyExpenses(orgId: string) {
  const [expenses, events] = await Promise.all([
    listWhere<{ event_id: string; amount: number; purchase_date: string; currency?: string }>(C.expenses, ["org_id", orgId]),
    listWhere<Ev>(C.events, ["org_id", orgId]),
  ]);
  const currencyByEvent = new Map(events.map((event) => [event.id, event.currency]));
  return expenses.map((expense) => ({ ...expense, currency: expense.currency ?? currencyByEvent.get(expense.event_id) ?? "UNKNOWN" }));
}

export async function countMembers(orgId: string): Promise<number> {
  return (await listWhere(C.memberships, ["org_id", orgId])).length;
}

export async function listAllOrganizations() {
  const orgs = (await db().collection(C.orgs).get()).docs.map((d) => ({ ...(d.data() as Organization & { created_at: string }), id: d.id }));
  return Promise.all(orgs.map(async (o) => ({
    ...o, members: (await listWhere(C.memberships, ["org_id", o.id])).length, events: (await listWhere(C.events, ["org_id", o.id])).length,
  })));
}
