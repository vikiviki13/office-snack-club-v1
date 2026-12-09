import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "../helpers/fake-firestore";

const fake = new FakeFirestore();
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => fake, adminAuth: () => ({}), adminBucket: () => ({}) }));

import { listEvents, loadOrgStats } from "@/lib/db/queries";

const orgId = "date-currency-org";
async function seedEvent(id: string, eventDate: string, currency: string, status = "open_for_joining") {
  await fake.collection("events").doc(id).set({ id, org_id: orgId, event_date: eventDate, currency, status, dish_name: id });
}

describe("organization date filtering and financial query grouping", () => {
  beforeEach(async () => {
    for (const col of ["events", "participants", "payments", "expenses"])
      for (const doc of fake.dump(col)) await fake.collection(col).doc(doc.id).delete();
  });

  it("uses organization midnight and includes today in upcoming across a year boundary", async () => {
    await seedEvent("dec-31", "2026-12-31", "INR");
    await seedEvent("jan-01", "2027-01-01", "INR");
    const justBefore = new Date("2026-12-31T18:29:59.999Z");
    expect((await listEvents(orgId, true, "upcoming", justBefore, "Asia/Kolkata")).map((e) => e.id).sort()).toEqual(["dec-31", "jan-01"]);
    expect(await listEvents(orgId, true, "past", justBefore, "Asia/Kolkata")).toEqual([]);
    const atMidnight = new Date("2026-12-31T18:30:00.000Z");
    expect((await listEvents(orgId, true, "past", atMidnight, "Asia/Kolkata")).map((e) => e.id)).toEqual(["dec-31"]);
    expect((await listEvents(orgId, true, "upcoming", atMidnight, "Asia/Kolkata")).map((e) => e.id)).toEqual(["jan-01"]);
  });

  it("keeps event collections and expenses grouped in their own currencies", async () => {
    await seedEvent("event-inr", "2026-12-31", "INR");
    await seedEvent("event-usd", "2027-01-01", "USD");
    await fake.collection("payments").doc("pay-inr").set({ org_id: orgId, event_id: "event-inr", status: "paid", amount: 100, currency: "INR" });
    await fake.collection("payments").doc("pay-usd-on-inr-event").set({ org_id: orgId, event_id: "event-inr", status: "paid", amount: 4, currency: "USD" });
    await fake.collection("payments").doc("pay-usd").set({ org_id: orgId, event_id: "event-usd", status: "paid", amount: 5, currency: "USD" });
    await fake.collection("expenses").doc("expense-inr").set({ org_id: orgId, event_id: "event-inr", amount: 30 });
    await fake.collection("expenses").doc("expense-usd-on-inr-event").set({ org_id: orgId, event_id: "event-inr", amount: 1, currency: "USD" });
    await fake.collection("expenses").doc("expense-usd").set({ org_id: orgId, event_id: "event-usd", amount: 2 });
    const rows = await loadOrgStats(orgId, 10);
    expect(rows.find((row) => row.event.id === "event-inr")).toMatchObject({ collected: 100, collectedByCurrency: { INR: 100, USD: 4 }, expenses: 30, expensesByCurrency: { INR: 30, USD: 1 } });
    expect(rows.find((row) => row.event.id === "event-usd")).toMatchObject({ collected: 5, collectedByCurrency: { USD: 5 }, expenses: 2, expensesByCurrency: { USD: 2 } });
  });
});
