import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "../helpers/fake-firestore";

const fake = new FakeFirestore();
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => fake, adminAuth: () => ({}), adminBucket: () => ({}) }));

import * as ops from "@/lib/db/ops";
import { getEventFor, getPaymentFor } from "@/lib/db/queries";
import { DomainError } from "@/lib/db/errors";

const OWNER_A = "u-owner-a";
const ORG_B_ADMIN = "u-org-b";
const PART = "u-part";
const VERIFIER = "u-verifier";
const PREP = "u-prep";
const ORGANIZER = "u-organizer";
const FINANCE = "u-finance";

let orgA: string;

const future = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const baseEvent = (over: object = {}) => ({
  title: "Security Test Event",
  dish_name: "Samosa",
  dish_description: null,
  event_date: new Date().toISOString().slice(0, 10),
  contribution_amount: 40,
  currency: "INR",
  collection_deadline: future(4),
  serving_time: future(5),
  location: "Cafeteria",
  max_participants: null,
  organizer_id: OWNER_A,
  description: null,
  special_instructions: null,
  visibility: "organization" as const,
  payment_method: "manual" as const,
  ...over,
});

const rejectsDomain = async (p: Promise<unknown>, msg?: string) => {
  const err = await p.then(() => null, (e) => e);
  expect(err).toBeInstanceOf(DomainError);
  if (msg) expect((err as Error).message.toLowerCase()).toContain(msg.toLowerCase());
};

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
    "ingredients",
    "recipes",
    "event_settlements",
  ]) {
    for (const d of fake.dump(c)) await fake.collection(c).doc(d.id).delete();
  }
  for (const [id, name] of [
    [OWNER_A, "Alice"],
    [ORG_B_ADMIN, "Bob"],
    [PART, "Pat"],
    [VERIFIER, "Vera"],
    [PREP, "Pete"],
    [ORGANIZER, "Owen"],
    [FINANCE, "Fiona"],
  ] as const) {
    await fake.collection("users").doc(id).set({ full_name: name, email: `${id}@x.test`, is_super_admin: false });
  }
  orgA = await ops.createOrganization(OWNER_A, "Org Alpha");
  await ops.createOrganization(ORG_B_ADMIN, "Org Beta");
  await fake.collection("memberships").doc(`${orgA}_${PART}`).set({ org_id: orgA, user_id: PART, role: "participant", created_at: new Date().toISOString() });
  await fake.collection("memberships").doc(`${orgA}_${VERIFIER}`).set({ org_id: orgA, user_id: VERIFIER, role: "payment_verifier", created_at: new Date().toISOString() });
  await fake.collection("memberships").doc(`${orgA}_${PREP}`).set({ org_id: orgA, user_id: PREP, role: "preparation_team", created_at: new Date().toISOString() });
  await fake.collection("memberships").doc(`${orgA}_${ORGANIZER}`).set({ org_id: orgA, user_id: ORGANIZER, role: "organizer", created_at: new Date().toISOString() });
  await fake.collection("memberships").doc(`${orgA}_${FINANCE}`).set({ org_id: orgA, user_id: FINANCE, role: "finance_manager", created_at: new Date().toISOString() });
});

describe("security boundaries & cross-organization isolation", () => {
  it("isolates events, payments, expenses, inventory, and settlements across organizations", async () => {
    const evA = await ops.createEvent(OWNER_A, orgA, baseEvent());
    await ops.setEventStatus(OWNER_A, evA, "open_for_joining");
    const payId = (await ops.joinEvent(PART, evA)).paymentId;
    await ops.submitPayment(PART, payId, "991122334455", null);

    expect(await getEventFor(ORG_B_ADMIN, evA)).toBeNull();
    expect(await getPaymentFor(ORG_B_ADMIN, payId)).toBeNull();
    await rejectsDomain(ops.verifyPayment(ORG_B_ADMIN, payId), "not allowed");
    await rejectsDomain(ops.markAttendance(ORG_B_ADMIN, `${evA}_${PART}`, "checked_in"), "not allowed");
    await rejectsDomain(ops.finalizeAndCloseSettlement(ORG_B_ADMIN, evA, {}), "not allowed");
    await rejectsDomain(
      ops.upsertIngredient(ORG_B_ADMIN, orgA, { name: "Oil", category: "Oil", unit: "l", available_qty: 1, min_stock_level: 0, estimated_unit_price: 100 }),
      "not allowed",
    );
  });

  it("blocks unauthorized role operations and privilege escalation", async () => {
    const evA = await ops.createEvent(OWNER_A, orgA, baseEvent({ requires_approval: true }));
    await rejectsDomain(ops.setEventStatus(PART, evA, "open_for_joining"), "not allowed");
    await rejectsDomain(ops.setEventStatus(PREP, evA, "pending_approval"));
    await rejectsDomain(ops.changeMemberRole(PART, orgA, PART, "admin"), "cannot change your own role");
    await rejectsDomain(ops.changeMemberRole(VERIFIER, orgA, VERIFIER, "owner"), "cannot change your own role");
    await rejectsDomain(ops.removeMember(VERIFIER, orgA, OWNER_A), "not allowed");
  });

  it("prevents payment manipulation, duplicate UTRs, and unauthorized settlement closure", async () => {
    const evA = await ops.createEvent(OWNER_A, orgA, baseEvent());
    await ops.setEventStatus(OWNER_A, evA, "open_for_joining");
    const p1 = (await ops.joinEvent(PART, evA)).paymentId;
    const p2 = (await ops.joinEvent(VERIFIER, evA)).paymentId;

    await rejectsDomain(ops.submitPayment(VERIFIER, p1, "123456789012", null), "not found");
    await ops.submitPayment(PART, p1, "123456789012", null);
    const dup = await ops.submitPayment(VERIFIER, p2, "123456789012", null);
    expect(dup.ok).toBe(false);

    await rejectsDomain(ops.finalizeAndCloseSettlement(VERIFIER, evA, {}), "not allowed");
  });

  it("rejects invalid lifecycle transitions and duplicate registration", async () => {
    const evA = await ops.createEvent(OWNER_A, orgA, baseEvent({ requires_approval: true }));
    await rejectsDomain(ops.setEventStatus(OWNER_A, evA, "open_for_joining"), "requires approval");
    await ops.setEventStatus(OWNER_A, evA, "pending_approval");
    await ops.setEventStatus(OWNER_A, evA, "approved");
    await ops.setEventStatus(OWNER_A, evA, "open_for_joining");

    await ops.joinEvent(PART, evA);
    await rejectsDomain(ops.joinEvent(PART, evA), "already joined");
  });

  it("enforces granular role capabilities across preparation_team, participant, organizer, and finance_manager", async () => {
    // Organizer can create events, transition non-approval statuses, and manage attendance
    const evA = await ops.createEvent(ORGANIZER, orgA, baseEvent());
    await ops.setEventStatus(ORGANIZER, evA, "open_for_joining");
    const payId = (await ops.joinEvent(PART, evA)).paymentId;
    await ops.submitPayment(PART, payId, "554433221100", null);
    await expect(ops.markAttendance(ORGANIZER, `${evA}_${PART}`, "checked_in")).resolves.toBeUndefined();

    // Preparation team cannot change event status, verify payments, approve expenses, or manage members
    await rejectsDomain(ops.setEventStatus(PREP, evA, "collection_closed"), "not allowed");
    await rejectsDomain(ops.verifyPayment(PREP, payId), "not allowed");
    await rejectsDomain(ops.createInvitation(PREP, orgA, "new@x.test", "participant"), "not allowed");

    // Employees/participants cannot perform any management operations
    await rejectsDomain(ops.createEvent(PART, orgA, baseEvent()), "not allowed");
    await rejectsDomain(ops.setEventStatus(PART, evA, "cancelled"), "not allowed");
    await rejectsDomain(ops.verifyPayment(PART, payId), "not allowed");
    await rejectsDomain(ops.markAttendance(PART, `${evA}_${PART}`, "checked_in"), "not allowed");
    await rejectsDomain(ops.saveSettlementReview(PART, evA, { status: "in_progress" }), "not allowed");
    await rejectsDomain(ops.createInvitation(PART, orgA, "new@x.test", "participant"), "not allowed");

    // Finance manager retains financial permissions (verify, approve expense, settlement) but not event/member creation
    await expect(ops.verifyPayment(FINANCE, payId)).resolves.toBeUndefined();
    const expId = await ops.createExpenseRecord(ORGANIZER, orgA, {
      event_id: evA,
      category: "ingredients",
      description: "Onions",
      amount: 25,
      purchase_date: new Date().toISOString().slice(0, 10),
      payment_method: "cash",
      paid_by: ORGANIZER,
    });
    await expect(ops.approveExpense(FINANCE, orgA, expId)).resolves.toBeUndefined();
    await expect(ops.saveSettlementReview(FINANCE, evA, { status: "in_progress", notes: "Finance review" })).resolves.toMatchObject({ status: "in_progress" });
    await rejectsDomain(ops.createEvent(FINANCE, orgA, baseEvent()), "not allowed");
    await rejectsDomain(ops.changeMemberRole(FINANCE, orgA, PART, "organizer"), "not allowed");
  });
});
