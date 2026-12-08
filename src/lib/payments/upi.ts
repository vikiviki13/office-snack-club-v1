export const VPA_REGEX = /^[A-Za-z0-9._-]{2,100}@[A-Za-z][A-Za-z0-9]{1,63}$/;
export const TXN_REF_REGEX = /^[A-Z0-9]{6,32}$/;

export interface UpiParams {
  payeeVpa: string;
  payeeName: string;
  amount: number | string;
  note: string;
  /** Internal payment reference. Many personal-VPA apps ignore it; it is a convenience, never proof of payment. */
  reference: string;
  currency?: string;
}

export function isValidVpa(v: string): boolean {
  return VPA_REGEX.test(v);
}

/** Same normalisation as the database function submit_payment(). */
export function normalizeTxnRef(input: string): string {
  return input.replace(/\s+/g, "").toUpperCase();
}

export function isValidTxnRef(input: string): boolean {
  return TXN_REF_REGEX.test(normalizeTxnRef(input));
}

/** Builds a upi://pay intent. Throws on an invalid VPA or amount so a broken QR is never shown. */
export function buildUpiUri(p: UpiParams): string {
  if (!isValidVpa(p.payeeVpa)) throw new Error("Invalid UPI ID");
  const amount = Number(p.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) throw new Error("Invalid amount");
  const q: [string, string][] = [
    ["pa", p.payeeVpa],
    ["pn", p.payeeName.slice(0, 60)],
    ["am", amount.toFixed(2)],
    ["cu", p.currency ?? "INR"],
    ["tn", p.note.slice(0, 80)],
    ["tr", p.reference.slice(0, 35)],
  ];
  // UPI apps expect %20 for spaces, not '+'
  return "upi://pay?" + q.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
}

export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  pending: "Pending",
  awaiting_verification: "Awaiting verification",
  paid: "Paid",
  failed: "Failed",
  expired: "Expired",
  refunded: "Refunded",
  rejected: "Rejected",
};
