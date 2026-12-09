import "server-only";
import { createHash, randomBytes } from "crypto";
import { adminDb } from "@/lib/firebase/admin";

export const db = () => adminDb();
export const nowIso = () => new Date().toISOString();
export const newId = () => randomBytes(10).toString("hex");
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export { DomainError } from "./errors";

export const C = {
  users: "users",
  orgs: "organizations",
  memberships: "memberships",
  invitations: "invitations",
  events: "events",
  templates: "event_templates",
  participants: "participants",
  payments: "payments",
  refunds: "refunds",
  txnLocks: "txn_locks",
  paymentSettings: "payment_settings",
  webhookEvents: "webhook_events",
  expenses: "expenses",
  expenseCategories: "expense_categories",
  settlements: "event_settlements",
  prepTasks: "prep_tasks",
  ingredients: "ingredients",
  recipes: "recipes",
  purchaseItems: "purchase_items",
  prepChecklists: "prep_checklists",
  notifications: "notifications",
  activity: "activity_logs",
  counters: "counters",
} as const;

export const membershipId = (orgId: string, uid: string) => `${orgId}_${uid}`;
export const participantId = (eventId: string, uid: string) => `${eventId}_${uid}`;

export async function getById<T>(col: string, id: string): Promise<(T & { id: string }) | null> {
  const s = await db().collection(col).doc(id).get();
  return s.exists ? ({ ...(s.data() as T), id: s.id }) : null;
}

/** Batch-fetches documents by ID in chunks of 100 to avoid N+1 Firestore reads. */
export async function getManyByIds<T>(col: string, ids: string[]): Promise<Map<string, T & { id: string }>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const map = new Map<string, T & { id: string }>();
  if (unique.length === 0) return map;

  const firestore = db() as FirebaseFirestore.Firestore & {
    getAll?: (...refs: FirebaseFirestore.DocumentReference[]) => Promise<FirebaseFirestore.DocumentSnapshot[]>;
  };

  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    const refs = chunk.map((id) => db().collection(col).doc(id));
    const snaps = typeof firestore.getAll === "function"
      ? await firestore.getAll(...refs)
      : await Promise.all(refs.map((r) => r.get()));
    for (const s of snaps) {
      if (s.exists) map.set(s.id, { ...(s.data() as T), id: s.id });
    }
  }
  return map;
}

type Where = [string, unknown];
export async function listWhere<T>(col: string, ...conds: Where[]): Promise<(T & { id: string })[]> {
  let q: FirebaseFirestore.Query = db().collection(col);
  for (const [f, v] of conds) q = q.where(f, "==", v);
  const s = await q.get();
  return s.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
}

export type BatchOp =
  | { type: "set"; ref: FirebaseFirestore.DocumentReference; data: object }
  | { type: "update"; ref: FirebaseFirestore.DocumentReference; data: object }
  | { type: "delete"; ref: FirebaseFirestore.DocumentReference };

/** Commits arbitrary numbers of Firestore writes in chunks of 400 (well under the 500-op limit). */
export async function commitInChunks(ops: BatchOp[]): Promise<void> {
  for (let i = 0; i < ops.length; i += 400) {
    const batch = db().batch();
    for (const op of ops.slice(i, i + 400)) {
      if (op.type === "set") batch.set(op.ref, op.data);
      else if (op.type === "update") batch.update(op.ref, op.data);
      else batch.delete(op.ref);
    }
    await batch.commit();
  }
}

export const byDateDesc = (field: string) => (a: object, b: object) =>
  String((b as Record<string, unknown>)[field] ?? "").localeCompare(String((a as Record<string, unknown>)[field] ?? ""));
