import type {
  AttendanceRecord,
  AttendanceStatus,
  DietaryPreference,
  DistributionStatus,
  EventSettlementMetrics,
  Expense,
  Payment,
  PaymentStatus,
  RefundRecord,
  RegistrationStatus,
} from "@/types";

export interface ParticipantRow {
  id: string;
  user_id: string;
  status: RegistrationStatus;
  joined_at: string;
  waitlist_position?: number | null;
  offer_expires_at?: string | null;
  dietary_preference?: DietaryPreference | null;
  dietary_notes?: string | null;
  allergies?: string | null;
  attendance_status?: AttendanceStatus;
  checked_in_at?: string | null;
  checked_in_by?: string | null;
  attendance_history?: AttendanceRecord[];
  distribution_status?: DistributionStatus;
  distributed_at?: string | null;
  distributed_by?: string | null;
  allocated_portions?: number;
  profiles: {
    full_name: string;
    email: string;
    phone: string | null;
    employee_id?: string | null;
    department?: string | null;
  } | null;
  payment: Pick<
    Payment,
    "id" | "status" | "amount" | "reference" | "upi_txn_ref" | "proof_path" | "rejection_reason" | "submitted_at" | "is_demo"
  > | null;
}

export interface EventSummary {
  joined: number;
  waitlisted: number;
  pendingApproval: number;
  paid: number;
  awaiting: number;
  pending: number;
  failed: number;
  checkedIn: number;
  distributed: number;
  uncollected: number;
  expected: number;
  confirmed: number;
  /** Confirmed paid portions + organizer-granted complimentary portions. Unverified payments never count. */
  portions: number;
  successRate: number;
}

const UNPAID: PaymentStatus[] = ["pending", "rejected", "expired", "failed"];

export function summarize(rows: ParticipantRow[], contribution: number, complimentary = 0): EventSummary {
  const active = rows.filter((r) => r.status === "joined");
  const paidRows = active.filter((r) => r.payment?.status === "paid");
  const confirmed = paidRows.reduce((s, r) => s + Number(r.payment?.amount ?? 0), 0);
  const failed = active.filter((r) => r.payment && (r.payment.status === "failed" || r.payment.status === "rejected")).length;
  return {
    joined: active.length,
    waitlisted: rows.filter((r) => r.status === "waitlisted").length,
    pendingApproval: rows.filter((r) => r.status === "pending_approval").length,
    paid: paidRows.length,
    awaiting: active.filter((r) => r.payment?.status === "awaiting_verification").length,
    pending: active.filter((r) => !r.payment || UNPAID.includes(r.payment.status)).length,
    failed,
    checkedIn: active.filter((r) => r.attendance_status === "checked_in").length,
    distributed: active.filter((r) => r.distribution_status === "distributed").length,
    uncollected: active.filter((r) => r.distribution_status === "uncollected").length,
    expected: round2(active.length * contribution),
    confirmed: round2(confirmed),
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

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Integer minor-unit (paise/cents) arithmetic to eliminate binary floating-point drift. */
export const toMinor = (amount: number | string): number => Math.round(Number(amount || 0) * 100);
export const fromMinor = (minor: number): number => minor / 100;

export interface PaymentLedgerSummary {
  expectedCollection: number;
  totalSubmitted: number;
  grossVerified: number;
  totalRefundsCompleted: number;
  netCollection: number;
  pendingVerification: number;
  rejectedTotal: number;
  outstandingAmount: number;
}

export function summarizePaymentLedger(
  payments: Pick<Payment, "status" | "amount">[],
  completedRefunds: { amount: number }[],
  expectedTotal?: number,
): PaymentLedgerSummary {
  let submittedMinor = 0;
  let verifiedMinor = 0;
  let pendingVerifMinor = 0;
  let rejectedMinor = 0;
  let activeExpectedMinor = 0;

  for (const p of payments) {
    const amt = toMinor(p.amount);
    if (p.status !== "expired") activeExpectedMinor += amt;
    if (["awaiting_verification", "paid", "refunded"].includes(p.status)) submittedMinor += amt;
    if (p.status === "paid" || p.status === "refunded") verifiedMinor += amt;
    if (p.status === "awaiting_verification") pendingVerifMinor += amt;
    if (p.status === "rejected" || p.status === "failed") rejectedMinor += amt;
  }

  const refundsMinor = completedRefunds.reduce((s, r) => s + toMinor(r.amount), 0);
  const netMinor = verifiedMinor - refundsMinor;
  const expectedMinor = expectedTotal !== undefined ? toMinor(expectedTotal) : activeExpectedMinor;
  const outstandingMinor = Math.max(0, expectedMinor - netMinor);

  return {
    expectedCollection: fromMinor(expectedMinor),
    totalSubmitted: fromMinor(submittedMinor),
    grossVerified: fromMinor(verifiedMinor),
    totalRefundsCompleted: fromMinor(refundsMinor),
    netCollection: fromMinor(netMinor),
    pendingVerification: fromMinor(pendingVerifMinor),
    rejectedTotal: fromMinor(rejectedMinor),
    outstandingAmount: fromMinor(outstandingMinor),
  };
}

export interface ExpenseBudgetSummary {
  estimatedBudget: number;
  approvedExpenses: number;
  pendingExpenses: number;
  actualPaidExpenses: number;
  budgetVariance: number;
  budgetUtilizationPct: number;
}

export function summarizeExpenseBudget(
  estimatedBudget: number | null | undefined,
  expenses: { amount: number; approved_amount?: number | null; reimbursed_amount?: number; approval_status?: string; payment_status?: string }[],
): ExpenseBudgetSummary {
  const estMinor = toMinor(estimatedBudget ?? 0);
  let approvedMinor = 0;
  let pendingMinor = 0;
  let paidMinor = 0;

  for (const x of expenses) {
    const status = x.approval_status ?? "approved"; // legacy expenses without status are treated as approved
    const amtMinor = toMinor(x.amount);
    if (status === "approved" || status === "paid") {
      approvedMinor += toMinor(x.approved_amount ?? x.amount);
    } else if (["draft", "submitted", "pending_approval"].includes(status)) {
      pendingMinor += amtMinor;
    }
    if (x.reimbursed_amount !== undefined) {
      paidMinor += toMinor(x.reimbursed_amount);
    } else if (x.payment_status === "paid" || status === "paid") {
      paidMinor += amtMinor;
    }
  }

  return {
    estimatedBudget: fromMinor(estMinor),
    approvedExpenses: fromMinor(approvedMinor),
    pendingExpenses: fromMinor(pendingMinor),
    actualPaidExpenses: fromMinor(paidMinor),
    budgetVariance: fromMinor(estMinor - approvedMinor),
    budgetUtilizationPct: estMinor > 0 ? Math.round((approvedMinor / estMinor) * 100) : 0,
  };
}

export interface SettlementEvaluation {
  metrics: EventSettlementMetrics;
  unverifiedPaymentCount: number;
  openRefundCount: number;
  pendingExpenseCount: number;
  closureBlockers: string[];
}

export function computeEventSettlement(
  payments: Pick<Payment, "status" | "amount">[],
  refunds: Pick<RefundRecord, "status" | "amount">[],
  expenses: Pick<Expense, "amount" | "approved_amount" | "reimbursed_amount" | "approval_status" | "payment_status" | "paid_by">[],
  expectedCollectionOverride?: number,
): SettlementEvaluation {
  const completedRefunds = refunds.filter((r) => r.status === "completed");
  const ledger = summarizePaymentLedger(payments, completedRefunds, expectedCollectionOverride);

  let submittedMinor = 0;
  let approvedMinor = 0;
  let paidMinor = 0;
  let pendingExpMinor = 0;
  let reimbObligationMinor = 0;
  let reimbPaidMinor = 0;
  let pendingExpenseCount = 0;

  for (const x of expenses) {
    const appStatus = x.approval_status ?? "approved";
    const amtMinor = toMinor(x.amount);
    const appAmtMinor = toMinor(x.approved_amount ?? x.amount);
    const reimbMinor = x.reimbursed_amount !== undefined ? toMinor(x.reimbursed_amount) : x.payment_status === "paid" || appStatus === "paid" ? appAmtMinor : 0;

    if (appStatus === "submitted" || appStatus === "pending_approval") {
      submittedMinor += amtMinor;
      pendingExpMinor += amtMinor;
      pendingExpenseCount++;
    } else if (appStatus === "draft") {
      pendingExpMinor += amtMinor;
      pendingExpenseCount++;
    } else if (appStatus === "approved" || appStatus === "paid") {
      approvedMinor += appAmtMinor;
      paidMinor += reimbMinor;
      if (x.paid_by) {
        reimbObligationMinor += appAmtMinor;
        reimbPaidMinor += reimbMinor;
      }
    }
  }

  const netMinor = toMinor(ledger.netCollection);
  const outstandingObligationsMinor = Math.max(0, approvedMinor - paidMinor);
  const outstandingReimbMinor = Math.max(0, reimbObligationMinor - reimbPaidMinor);
  const availableBalanceMinor = netMinor - paidMinor;
  const reconciledPositionMinor = netMinor - approvedMinor;

  const unverifiedPaymentCount = payments.filter((p) => p.status === "awaiting_verification").length;
  const openRefundCount = refunds.filter((r) => ["requested", "approved", "processing"].includes(r.status)).length;

  const closureBlockers: string[] = [];
  if (unverifiedPaymentCount > 0) closureBlockers.push(`${unverifiedPaymentCount} payment(s) awaiting verification`);
  if (openRefundCount > 0) closureBlockers.push(`${openRefundCount} refund(s) still open`);
  if (pendingExpenseCount > 0) closureBlockers.push(`${pendingExpenseCount} expense(s) pending review`);

  return {
    metrics: {
      expectedCollection: ledger.expectedCollection,
      verifiedPayments: ledger.grossVerified,
      completedRefunds: ledger.totalRefundsCompleted,
      netCollection: ledger.netCollection,
      submittedExpenses: fromMinor(submittedMinor),
      approvedExpenses: fromMinor(approvedMinor),
      paidExpenses: fromMinor(paidMinor),
      pendingExpenses: fromMinor(pendingExpMinor),
      totalReimbursementObligations: fromMinor(reimbObligationMinor),
      reimbursementsPaid: fromMinor(reimbPaidMinor),
      outstandingReimbursements: fromMinor(outstandingReimbMinor),
      outstandingObligations: fromMinor(outstandingObligationsMinor),
      availableBalance: fromMinor(availableBalanceMinor),
      reconciledPosition: fromMinor(reconciledPositionMinor),
    },
    unverifiedPaymentCount,
    openRefundCount,
    pendingExpenseCount,
    closureBlockers,
  };
}
