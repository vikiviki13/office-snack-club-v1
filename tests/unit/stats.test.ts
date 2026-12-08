import { describe, expect, it } from "vitest";
import { financials, summarize, type ParticipantRow } from "@/lib/stats";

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
