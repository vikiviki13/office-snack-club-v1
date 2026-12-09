import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "../helpers/fake-firestore";

const fake = new FakeFirestore();
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => fake, adminAuth: () => ({}), adminBucket: () => ({}) }));

import * as ops from "@/lib/db/ops";
import { buildReportData } from "@/lib/reports/export";
import { loadOrgReportDataset } from "@/lib/reports/loader";

const ADMIN = "u-admin";
const ORG = "u-org";
const P1 = "u-p1";
const P2 = "u-p2";

const future = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

describe("full end-to-end event lifecycle", () => {
  beforeEach(async () => {
    for (const c of [
      "users",
      "organizations",
      "memberships",
      "invitations",
      "events",
      "participants",
      "payments",
      "refunds",
      "txn_locks",
      "payment_settings",
      "notifications",
      "activity_logs",
      "counters",
      "expenses",
      "prep_tasks",
      "prep_checklists",
      "ingredients",
      "recipes",
      "purchase_items",
      "event_settlements",
    ]) {
      for (const d of fake.dump(c)) await fake.collection(c).doc(d.id).delete();
    }
    for (const [id, name] of [
      [ADMIN, "Admin"],
      [ORG, "Olga"],
      [P1, "Arun"],
      [P2, "Bhavna"],
    ] as const) {
      await fake.collection("users").doc(id).set({ full_name: name, email: `${id}@x.test`, is_super_admin: false, department: "Engineering" });
    }
  });

  it("executes organization -> invite -> approval -> registration -> payments -> refund -> food/prep -> distribution -> expenses -> settlement -> reports", async () => {
    const orgId = await ops.createOrganization(ADMIN, "Acme Tech");
    const invOrg = await ops.createInvitation(ADMIN, orgId, "u-org@x.test", "organizer");
    const invP1 = await ops.createInvitation(ADMIN, orgId, undefined, "participant");
    const invP2 = await ops.createInvitation(ADMIN, orgId, undefined, "participant");
    await ops.acceptInvitation(ORG, invOrg);
    await ops.acceptInvitation(P1, invP1);
    await ops.acceptInvitation(P2, invP2);

    const eventId = await ops.createEvent(ORG, orgId, {
      title: "Friday Bajji",
      dish_name: "Onion Bajji",
      dish_description: null,
      event_date: new Date().toISOString().slice(0, 10),
      contribution_amount: 50,
      currency: "INR",
      collection_deadline: future(4),
      serving_time: future(5),
      location: "Cafeteria",
      max_participants: 20,
      organizer_id: ORG,
      description: null,
      special_instructions: null,
      visibility: "organization",
      payment_method: "manual",
      requires_approval: true,
    });

    await ops.setEventStatus(ORG, eventId, "pending_approval");
    await ops.setEventStatus(ADMIN, eventId, "approved");
    await ops.setEventStatus(ORG, eventId, "open_for_joining");

    const pay1 = (await ops.joinEvent(P1, eventId, { dietary_preference: "vegetarian" })).paymentId;
    const pay2 = (await ops.joinEvent(P2, eventId, { dietary_preference: "vegan", allergies: "Peanuts" })).paymentId;

    await ops.submitPayment(P1, pay1, "UTR10000001", null);
    await ops.submitPayment(P2, pay2, "UTR10000002", null);
    await ops.verifyPayment(ADMIN, pay1);
    await ops.verifyPayment(ADMIN, pay2);

    // Refund P2
    const rfId = await ops.requestRefund(ORG, pay2, 50, "Could not attend");
    await ops.approveRefund(ADMIN, rfId);
    await ops.completeRefund(ADMIN, rfId, "REF-UTR-02");

    await ops.setEventStatus(ORG, eventId, "collection_closed");

    // Food planning, inventory & purchasing
    const ingId = await ops.upsertIngredient(ORG, orgId, {
      name: "Gram flour",
      category: "Dry goods",
      unit: "g",
      available_qty: 500,
      min_stock_level: 100,
      estimated_unit_price: 0.1,
    });
    const recId = await ops.createRecipe(ORG, orgId, {
      name: "Bajji Mix",
      category: "snacks",
      servings: 1,
      prep_time_minutes: 20,
      ingredients: [{ ingredient_id: ingId, name: "Gram flour", quantity: 100, unit: "g" }],
    });
    await ops.applyRecipeToEvent(ORG, eventId, recId, 2);
    const purItem = fake.dump("purchase_items")[0];
    await ops.updatePurchaseItem(ORG, eventId, purItem.id, { status: "purchased", actual_cost: 20 });

    // Prep checklists & snacks ready
    await ops.seedDefaultChecklists(ORG, eventId);
    for (const c of fake.dump("prep_checklists").filter((x) => x.event_id === eventId && x.mandatory)) {
      await ops.toggleChecklistItem(ORG, c.id, true);
    }
    await ops.setPrepStage(ORG, eventId, "preparation_started");
    await ops.setPrepStage(ORG, eventId, "snacks_ready");

    // Attendance & distribution
    await ops.markAttendance(ORG, `${eventId}_${P1}`, "checked_in");
    await ops.markDistribution(ORG, `${eventId}_${P1}`, "distributed");
    await ops.setEventStatus(ORG, eventId, "distribution_completed");

    // Expenses & reimbursement
    const expId = await ops.createExpenseRecord(ORG, orgId, {
      event_id: eventId,
      category: "ingredients",
      description: "Flour & oil",
      amount: 20,
      purchase_date: new Date().toISOString().slice(0, 10),
      payment_method: "upi",
      paid_by: ORG,
    });
    await ops.approveExpense(ADMIN, orgId, expId);
    await ops.recordReimbursement(ADMIN, orgId, expId, 20, "REIMB-01", new Date().toISOString().slice(0, 10));

    // Settlement & closure
    const settlement = await ops.finalizeAndCloseSettlement(ADMIN, eventId, { notes: "All clear" });
    expect(settlement.status).toBe("closed");
    expect(settlement.snapshot.verifiedPayments).toBe(100);
    expect(settlement.snapshot.completedRefunds).toBe(50);
    expect(settlement.snapshot.netCollection).toBe(50);
    expect(settlement.snapshot.paidExpenses).toBe(20);
    expect(settlement.snapshot.availableBalance).toBe(30);

    // Reports
    const ds = await loadOrgReportDataset(orgId);
    const setReport = buildReportData(ds, { report: "settlement" });
    expect(setReport.rows).toHaveLength(1);
    expect(setReport.rows[0]).toContain("closed");
  });
});
