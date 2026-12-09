import "server-only";
import { createHash, randomBytes } from "crypto";
import { adminDb } from "@/lib/firebase/admin";

export const db = () => adminDb();
export const nowIso = () => new Date().toISOString();
export const newId = () => randomBytes(10).toString("hex");
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export { DomainError } from "./errors";

export const C = {
  users: "users", orgs: "organizations", memberships: "memberships", invitations: "invitations", orgAdminGuards: "org_admin_guards", events: "events",
  participants: "participants", payments: "payments", txnLocks: "txn_locks", paymentSettings: "payment_settings",
  webhookEvents: "webhook_events", expenses: "expenses", prepTasks: "prep_tasks", notifications: "notifications",
  activity: "activity_logs", counters: "counters", dishCategories: "dish_categories", savedDishes: "saved_dishes",
} as const;

export const membershipId = (orgId: string, uid: string) => `${orgId}_${uid}`;
export const participantId = (eventId: string, uid: string) => `${eventId}_${uid}`;

export async function getById<T>(col: string, id: string): Promise<(T & { id: string }) | null> {
  const s = await db().collection(col).doc(id).get();
  return s.exists ? ({ ...(s.data() as T), id: s.id }) : null;
}

type Where = [string, unknown];
export async function listWhere<T>(col: string, ...conds: Where[]): Promise<(T & { id: string })[]> {
  let q: FirebaseFirestore.Query = db().collection(col);
  for (const [f, v] of conds) q = q.where(f, "==", v);
  const s = await q.get();
  return s.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
}

export const byDateDesc = (field: string) => (a: object, b: object) => String((b as Record<string, unknown>)[field] ?? "").localeCompare(String((a as Record<string, unknown>)[field] ?? ""));
