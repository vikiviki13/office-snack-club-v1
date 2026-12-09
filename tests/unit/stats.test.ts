import { describe, expect, it } from "vitest";
import { computeEventSettlement, financials, summarize, summarizeExpenseBudget, summarizePaymentLedger, type ParticipantRow } from "@/lib/stats";

const row = (id: string, status: "joined" | "cancelled", pay: string | null): ParticipantRow => ({
  id, user_id: id, status, joined_at: "2026-12-04T00:00:00Z", profiles: { full_name: id, email: `${id}@x.test`, phone: null },
  payment: pay ? { id: `p${id}`, status: pay as never, amount: 30, reference: `R${id}`, upi_txn_ref: null, proof_path: null, rejection_reason: null, submitted_at: null, is_demo: false } : null,
});

describe("event summary (the Onion Bajji example)", () => {
  const rows = [
    ...Array.from({ length: 16 }, (_, i) => row(`a${i}`, "joined", "paid")),
    row("w1", "joined", "awaiting_verification"), row("w2", "joined", "awaiting_verification"),
    row("p1", "joined", "pending"), row("p2", "joined", "rejected"),
    row("c1", "cancelled", "expired"),
  ];
  const s = summarize(rows, 30);
  it("counts 20 joined, 16 paid, 4 pending", () => {
    expect(s.joined).toBe(20);
    expect(s.paid).toBe(16);
    expect(s.pending + s.awaiting).toBe(4);
  });
  it("confirms ₹480 and 16 portions; unverified payments do not count", () => {
    expect(s.confirmed).toBe(480);
    expect(s.expected).toBe(600);
    expect(s.portions).toBe(16);
    expect(s.successRate).toBe(80);
  });
  it("keeps complimentary portions separate from collection", () => {
    const c = summarize(rows, 30, 3);
    expect(c.portions).toBe(19);
    expect(c.confirmed).toBe(480);
  });
  it("cancelled participants are ignored", () => {
    expect(summarize([row("c", "cancelled", "paid")], 30).paid).toBe(0);
  });
});

describe("financials", () => {
  it("remaining = collection − expenses, rounded to paise", () => {
    expect(financials(480, 210.5)).toEqual({ collection: 480, expenses: 210.5, balance: 269.5 });
    expect(financials(0.1 + 0.2, 0).collection).toBe(0.3);
    expect(financials(100, 150).balance).toBe(-50);
  });
});

describe("payment ledger (decimal-safe)", () => {
  it("computes gross verified, refunds, net, pending, rejected, and outstanding without float drift", () => {
    const ledger = summarizePaymentLedger(
      [
        { status: "paid", amount: 10.1 },
        { status: "refunded", amount: 20.2 },
        { status: "awaiting_verification", amount: 30.3 },
        { status: "rejected", amount: 5.5 },
        { status: "pending", amount: 15.0 },
      ],
      [{ amount: 20.2 }],
    );
    expect(ledger.grossVerified).toBe(30.3);
    expect(ledger.totalRefundsCompleted).toBe(20.2);
    expect(ledger.netCollection).toBe(10.1);
    expect(ledger.pendingVerification).toBe(30.3);
    expect(ledger.rejectedTotal).toBe(5.5);
    expect(ledger.expectedCollection).toBe(81.1);
    expect(ledger.outstandingAmount).toBe(71);
  });
});

describe("expense budget comparison", () => {
  it("computes variance, utilization, approved, pending, and actual reimbursed accurately", () => {
    const b = summarizeExpenseBudget(500, [
      { amount: 200, approved_amount: 200, reimbursed_amount: 200, approval_status: "paid", payment_status: "paid" },
      { amount: 150, approved_amount: 150, reimbursed_amount: 50, approval_status: "approved", payment_status: "partially_reimbursed" },
      { amount: 80, approval_status: "pending_approval", payment_status: "unpaid" },
      { amount: 40, approval_status: "rejected", payment_status: "unpaid" },
    ]);
    expect(b.estimatedBudget).toBe(500);
    expect(b.approvedExpenses).toBe(350);
    expect(b.pendingExpenses).toBe(80);
    expect(b.actualPaidExpenses).toBe(250);
    expect(b.budgetVariance).toBe(150);
    expect(b.budgetUtilizationPct).toBe(70);
  });
});

describe("event settlement reconciliation engine", () => {
  it("distinguishes actual cash outflows from unpaid approved obligations and detects closure blockers", () => {
    const res = computeEventSettlement(
      [
        { status: "paid", amount: 300 },
        { status: "refunded", amount: 30 },
        { status: "awaiting_verification", amount: 30 },
      ],
      [{ status: "completed", amount: 30 }],
      [
        { amount: 150, approved_amount: 150, reimbursed_amount: 100, approval_status: "approved", payment_status: "partially_reimbursed", paid_by: "u1" },
        { amount: 50, approval_status: "pending_approval", payment_status: "unpaid", paid_by: null },
      ],
    );
    expect(res.metrics.verifiedPayments).toBe(330);
    expect(res.metrics.completedRefunds).toBe(30);
    expect(res.metrics.netCollection).toBe(300);
    expect(res.metrics.approvedExpenses).toBe(150);
    expect(res.metrics.paidExpenses).toBe(100);
    expect(res.metrics.outstandingObligations).toBe(50);
    expect(res.metrics.availableBalance).toBe(200); // 300 - 100 actual cash paid
    expect(res.metrics.reconciledPosition).toBe(150); // 300 - 150 approved
    expect(res.closureBlockers).toHaveLength(2); // 1 awaiting payment + 1 pending expense
  });
});
