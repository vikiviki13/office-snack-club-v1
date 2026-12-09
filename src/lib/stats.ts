import type { Payment, PaymentStatus } from "@/types";

export interface ParticipantRow {
  id: string;
  user_id: string;
  status: "joined" | "cancelled";
  joined_at: string;
  profiles: { full_name: string; email: string; phone: string | null } | null;
  payment: (Pick<Payment, "id" | "status" | "amount" | "currency" | "reference" | "upi_txn_ref" | "proof_path" | "rejection_reason" | "submitted_at" | "is_demo"> &
    Partial<Pick<Payment, "created_at" | "verified_at" | "verification_source" | "provider" | "provider_transaction_id">>) | null;
}

export interface EventSummary {
  joined: number;
  paid: number;
  awaiting: number;
  pending: number;
  failed: number;
  expected: number;
  confirmed: number;
  confirmedByCurrency: Record<string, number>;
  /** Confirmed paid portions + organizer-granted complimentary portions. Unverified payments never count. */
  portions: number;
  successRate: number;
}

const UNPAID: PaymentStatus[] = ["pending", "rejected", "expired", "failed"];

export function summarize(rows: ParticipantRow[], contribution: number, complimentary = 0, eventCurrency = "INR"): EventSummary {
  const active = rows.filter((r) => r.status === "joined");
  const paidRows = active.filter((r) => r.payment?.status === "paid");
  const confirmedByCurrency = sumByCurrency(paidRows.map((r) => ({ amount: Number(r.payment?.amount ?? 0), currency: r.payment?.currency ?? eventCurrency })));
  const confirmed = confirmedByCurrency[eventCurrency] ?? 0;
  const failed = active.filter((r) => r.payment && (r.payment.status === "failed" || r.payment.status === "rejected")).length;
  return {
    joined: active.length,
    paid: paidRows.length,
    awaiting: active.filter((r) => r.payment?.status === "awaiting_verification").length,
    pending: active.filter((r) => !r.payment || UNPAID.includes(r.payment.status)).length,
    failed,
    expected: round2(active.length * contribution),
    confirmed: round2(confirmed),
    confirmedByCurrency,
    portions: paidRows.length + complimentary,
    successRate: active.length ? Math.round((paidRows.length / active.length) * 100) : 0,
  };
}

export function financials(collection: number, expenses: number) {
  const c = round2(collection);
  const e = round2(expenses);
  // Informational only: the remainder is not automatically refundable or distributable.
  return { collection: c, expenses: e, balance: round2(c - e) };
}

export function sumByCurrency(rows: { amount: number; currency: string }[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const row of rows) totals[row.currency] = (totals[row.currency] ?? 0) + Number(row.amount);
  for (const currency of Object.keys(totals)) totals[currency] = round2(totals[currency]);
  return totals;
}

export function mergeCurrencyTotals(...groups: Record<string, number>[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const group of groups) for (const [currency, amount] of Object.entries(group)) totals[currency] = (totals[currency] ?? 0) + amount;
  for (const currency of Object.keys(totals)) totals[currency] = round2(totals[currency]);
  return totals;
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** PostgREST returns a to-one embed as an object; tolerate an array too. */
export function one<T>(v: T | T[] | null | undefined): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
}
