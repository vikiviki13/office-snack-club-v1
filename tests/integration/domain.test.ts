import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "../helpers/fake-firestore";

const fake = new FakeFirestore();
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => fake, adminAuth: () => ({}), adminBucket: () => ({}) }));

import * as ops from "@/lib/db/ops";
import { getEventFor, listParticipantRows, countDuplicateAttempts } from "@/lib/db/queries";
import { summarize } from "@/lib/stats";
import { DomainError } from "@/lib/db/errors";
import { sha256 } from "@/lib/db/core";
import { seedDemo } from "@/lib/db/seed-data";

const ADMIN = "u-admin", ORG_B_ADMIN = "u-bob", ARUN = "u-arun", DEV = "u-dev", ORGANIZER = "u-org";
let orgId: string;

async function user(id: string, name: string, extra: object = {}) {
  await fake.collection("users").doc(id).set({ full_name: name, email: `${name.toLowerCase()}@x.test`, phone: null, is_super_admin: false, ...extra });
}
const future = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const row = (over: object = {}) => ({
  title: "Friday snacks", dish_name: "Onion Bajji", dish_description: null, event_date: new Date().toISOString().slice(0, 10), contribution_amount: 30, currency: "INR",
  collection_deadline: future(5), serving_time: future(6), location: "Office Cafeteria", max_participants: null, organizer_id: ADMIN, description: null, special_instructions: null,
  visibility: "organization" as const, payment_method: "manual" as const, ...over,
});
async function member(uid: string, role: "participant" | "organizer" = "participant") {
  await fake.collection("memberships").doc(`${orgId}_${uid}`).set({ org_id: orgId, user_id: uid, role, created_at: new Date().toISOString() });
}
async function openEvent(over: object = {}) {
  const id = await ops.createEvent(ADMIN, orgId, row(over));
  await ops.setEventStatus(ADMIN, id, "open_for_joining");
  return id;
}
const rejects = async (p: Promise<unknown>, msg: string) => { const e = await p.then(() => null, (x) => x); expect(e).toBeInstanceOf(DomainError); expect((e as Error).message.toLowerCase()).toContain(msg.toLowerCase()); };

beforeEach(async () => {
  for (const c of ["users", "organizations", "memberships", "invitations", "events", "participants", "payments", "txn_locks", "payment_settings", "notifications", "activity_logs", "counters", "expenses", "prep_tasks"])
    for (const d of fake.dump(c)) await fake.collection(c).doc(d.id).delete();
  await Promise.all([user(ADMIN, "Alice"), user(ARUN, "Arun"), user(DEV, "Dev"), user(ORG_B_ADMIN, "Bob"), user(ORGANIZER, "Olga")]);
  orgId = await ops.createOrganization(ADMIN, "Acme Office");
  await member(ARUN); await member(DEV);
});

describe("organizations and invitations", () => {
  it("creator becomes admin; payment settings exist", async () => {
    expect(await ops.getRole(orgId, ADMIN)).toBe("admin");
    expect(fake.dump("payment_settings")).toHaveLength(1);
    await rejects(ops.createOrganization(ADMIN, "x"), "too short");
  });
  it("invitation tokens are hashed, single-use, and email-locked", async () => {
    const token = await ops.createInvitation(ADMIN, orgId, "olga@x.test", "organizer");
    expect(JSON.stringify(fake.dump("invitations"))).not.toContain(token);
    expect(fake.dump("invitations")[0].token_hash).toBe(sha256(token));
    await rejects(ops.acceptInvitation(ORG_B_ADMIN, token), "different email");
    await rejects(ops.acceptInvitation(ORGANIZER, "wrong"), "invalid");
    expect(await ops.acceptInvitation(ORGANIZER, token)).toBe(orgId);
    expect(await ops.getRole(orgId, ORGANIZER)).toBe("organizer");
    await rejects(ops.acceptInvitation(ORGANIZER, token), "invalid");
  });
  it("only admins can invite admins; participants can't invite at all", async () => {
    await member(ORGANIZER, "organizer");
    await rejects(ops.createInvitation(ORGANIZER, orgId, undefined, "admin"), "not allowed");
    await expect(ops.createInvitation(ORGANIZER, orgId, undefined, "participant")).resolves.toBeTruthy();
    await rejects(ops.createInvitation(ARUN, orgId, undefined, "participant"), "not allowed");
  });
  it("expired invitations are refused", async () => {
    const token = await ops.createInvitation(ADMIN, orgId, undefined, "participant");
    const inv = fake.dump("invitations")[0];
    await fake.collection("invitations").doc(inv.id).update({ expires_at: new Date(Date.now() - 1000).toISOString() });
    await rejects(ops.acceptInvitation(ORGANIZER, token), "expired");
  });
});

describe("event creation and lifecycle", () => {
  it("generates sequential codes and keeps drafts away from participants", async () => {
    const a = await ops.createEvent(ADMIN, orgId, row());
    const b = await ops.createEvent(ADMIN, orgId, row({ title: "Second" }));
    const codes = fake.dump("events").map((e) => e.code).sort();
    expect(codes[0]).toMatch(/^EVT-\d{4}-001$/);
    expect(codes[1]).toMatch(/^EVT-\d{4}-002$/);
    expect(await getEventFor(ARUN, a)).toBeNull();
    expect(await getEventFor(ADMIN, b)).not.toBeNull();
  });
  it("participants cannot create events or change status", async () => {
    await rejects(ops.createEvent(ARUN, orgId, row()), "not allowed");
    const id = await ops.createEvent(ADMIN, orgId, row());
    await rejects(ops.setEventStatus(ARUN, id, "open_for_joining"), "not allowed");
  });
  it("rejects illegal transitions", async () => {
    const id = await ops.createEvent(ADMIN, orgId, row());
    await rejects(ops.setEventStatus(ADMIN, id, "completed"), "cannot move");
    await ops.setEventStatus(ADMIN, id, "open_for_joining");
    await rejects(ops.setEventStatus(ADMIN, id, "snacks_ready"), "cannot move");
  });
  it("publishing notifies members except the actor", async () => {
    await openEvent();
    const n = fake.dump("notifications").filter((x) => x.type === "event_published");
    expect(n.map((x) => x.user_id).sort()).toEqual([ARUN, DEV].sort());
  });
  it("other organizations cannot see or touch the event", async () => {
    const id = await openEvent();
    await ops.createOrganization(ORG_B_ADMIN, "Other Co");
    expect(await getEventFor(ORG_B_ADMIN, id)).toBeNull();
    await rejects(ops.setEventStatus(ORG_B_ADMIN, id, "cancelled"), "not allowed");
    await rejects(ops.joinEvent(ORG_B_ADMIN, id), "event not found");
  });
});

describe("joining", () => {
  it("creates a participant and a pending payment with a readable reference", async () => {
    const id = await openEvent();
    const { paymentId } = await ops.joinEvent(ARUN, id);
    const pay = fake.dump("payments").find((p) => p.id === paymentId)!;
    expect(pay.reference).toMatch(/^OSC-\d{4}-001-ARUN$/);
    expect(pay.status).toBe("pending");
    expect(pay.amount).toBe(30);
  });
  it("prevents duplicate registration, joining before open, after the deadline, and over capacity", async () => {
    const draft = await ops.createEvent(ADMIN, orgId, row());
    await rejects(ops.joinEvent(ARUN, draft), "not open");
    const id = await openEvent({ max_participants: 1 });
    await ops.joinEvent(ARUN, id);
    await rejects(ops.joinEvent(ARUN, id), "already joined");
    await rejects(ops.joinEvent(DEV, id), "full");
    const late = await openEvent({ collection_deadline: new Date(Date.now() - 1000).toISOString(), serving_time: future(1) });
    await rejects(ops.joinEvent(DEV, late), "deadline");
  });
  it("two people with the same name get different references", async () => {
    await user("u-arun2", "Arun"); await member("u-arun2");
    const id = await openEvent();
    await ops.joinEvent(ARUN, id); await ops.joinEvent("u-arun2", id);
    expect(new Set(fake.dump("payments").map((p) => p.reference)).size).toBe(2);
  });
  it("invite-link events let outsiders join; organization-only events do not", async () => {
    const link = await openEvent({ visibility: "invite_link" });
    const token = fake.dump("events").find((e) => e.id === link)!.share_token as string;
    expect(await ops.joinByToken(ORG_B_ADMIN, token)).toBe(link);
    expect(await ops.getRole(orgId, ORG_B_ADMIN)).toBe("participant");
    const closed = await openEvent();
    const t2 = fake.dump("events").find((e) => e.id === closed)!.share_token as string;
    await rejects(ops.joinByToken("u-stranger", t2), "only open");
  });
  it("leaving is allowed before payment, then rejoining restores the same payment", async () => {
    const id = await openEvent();
    const { paymentId } = await ops.joinEvent(ARUN, id);
    await ops.leaveEvent(ARUN, id);
    expect(fake.dump("payments").find((p) => p.id === paymentId)!.status).toBe("expired");
    const again = await ops.joinEvent(ARUN, id);
    expect(again.paymentId).toBe(paymentId);
    expect(fake.dump("payments").find((p) => p.id === paymentId)!.status).toBe("pending");
  });
});

describe("payments", () => {
  let ev: string, arunPay: string, devPay: string;
  beforeEach(async () => {
    ev = await openEvent();
    arunPay = (await ops.joinEvent(ARUN, ev)).paymentId;
    devPay = (await ops.joinEvent(DEV, ev)).paymentId;
  });
  it("validates and normalises the transaction reference", async () => {
    await rejects(ops.submitPayment(ARUN, arunPay, "abc", null), "transaction reference");
    expect((await ops.submitPayment(ARUN, arunPay, "upi 4021 8877 3311", null)).ok).toBe(true);
    const p = fake.dump("payments").find((x) => x.id === arunPay)!;
    expect(p.status).toBe("awaiting_verification");
    expect(p.upi_txn_ref).toBe("UPI402188773311");
  });
  it("nobody can submit for someone else's payment, or edit after submitting", async () => {
    await rejects(ops.submitPayment(DEV, arunPay, "ABC123456789", null), "not found");
    await ops.submitPayment(ARUN, arunPay, "ABC123456789", null);
    await rejects(ops.submitPayment(ARUN, arunPay, "ZZZ123456789", null), "can no longer");
  });
  it("blocks a reused transaction reference and records a duplicate alert", async () => {
    await ops.submitPayment(ARUN, arunPay, "402188773311", null);
    const r = await ops.submitPayment(DEV, devPay, "4021 8877 3311", null);
    expect(r.ok).toBe(false);
    expect(await countDuplicateAttempts(ev)).toBe(1);
    expect(fake.dump("payments").find((x) => x.id === devPay)!.status).toBe("pending");
  });
  it("rejecting frees the reference and notifies the payer", async () => {
    await ops.submitPayment(ARUN, arunPay, "402188773311", null);
    await rejects(ops.rejectPayment(ADMIN, arunPay, " "), "reason");
    await ops.rejectPayment(ADMIN, arunPay, "Amount not received");
    expect(fake.dump("notifications").some((n) => n.type === "payment_rejected" && n.user_id === ARUN)).toBe(true);
    expect((await ops.submitPayment(DEV, devPay, "402188773311", null)).ok).toBe(true);
    expect((await ops.submitPayment(ARUN, arunPay, "999988887777", null)).ok).toBe(true);
  });
  it("only organizers verify; participants and other orgs cannot", async () => {
    await ops.submitPayment(ARUN, arunPay, "402188773311", null);
    await rejects(ops.verifyPayment(ARUN, arunPay), "not allowed");
    await rejects(ops.verifyPayment(DEV, arunPay), "not allowed");
    await ops.createOrganization(ORG_B_ADMIN, "Other Co");
    await rejects(ops.verifyPayment(ORG_B_ADMIN, arunPay), "not allowed");
    await ops.verifyPayment(ADMIN, arunPay);
    const p = fake.dump("payments").find((x) => x.id === arunPay)!;
    expect(p.status).toBe("paid");
    expect(p.verified_by).toBe(ADMIN);
    await rejects(ops.verifyPayment(ADMIN, arunPay), "already");
  });
  it("an organizer cannot verify their own payment (an admin can)", async () => {
    await member(ORGANIZER, "organizer");
    const id = (await ops.joinEvent(ORGANIZER, ev)).paymentId;
    await rejects(ops.verifyPayment(ORGANIZER, id), "another organizer");
    await expect(ops.verifyPayment(ADMIN, id)).resolves.toBeUndefined();
  });
  it("refunds only apply to paid payments", async () => {
    await rejects(ops.refundPayment(ADMIN, arunPay), "only paid");
    await ops.verifyPayment(ADMIN, arunPay);
    await rejects(ops.removeParticipant(ADMIN, `${ev}_${ARUN}`), "refund");
    await ops.refundPayment(ADMIN, arunPay);
    await expect(ops.removeParticipant(ADMIN, `${ev}_${ARUN}`)).resolves.toBeUndefined();
  });
});

describe("collection, preparation and snack-ready", () => {
  it("closing expires unpaid requests, reopening restores them, and only paid people are told snacks are ready", async () => {
    const ev = await openEvent();
    const a = (await ops.joinEvent(ARUN, ev)).paymentId;
    const d = (await ops.joinEvent(DEV, ev)).paymentId;
    await ops.verifyPayment(ADMIN, a);
    await ops.setEventStatus(ADMIN, ev, "collection_closed");
    expect(fake.dump("payments").find((p) => p.id === d)!.status).toBe("expired");
    expect(fake.dump("payments").find((p) => p.id === a)!.status).toBe("paid");
    await rejects(ops.joinEvent("u-late", ev), "not found");
    await ops.setEventStatus(ADMIN, ev, "open_for_joining");
    expect(fake.dump("payments").find((p) => p.id === d)!.status).toBe("pending");
    await ops.setEventStatus(ADMIN, ev, "collection_closed");

    await rejects(ops.setPrepStage(ARUN, ev, "preparation_started"), "not allowed");
    await ops.setPrepStage(ADMIN, ev, "ingredients_purchased");
    await ops.setPrepStage(ADMIN, ev, "preparation_started");
    expect(fake.dump("events")[0].status).toBe("preparation_started");
    await ops.setPrepStage(ADMIN, ev, "cooking_completed");
    await ops.setPrepStage(ADMIN, ev, "snacks_ready");
    const ready = fake.dump("notifications").filter((n) => n.type === "snacks_ready");
    expect(ready.map((n) => n.user_id)).toEqual([ARUN]);
    expect(ready[0].title).toBe("🥘 SNACKS ARE READY!");
    expect(ready[0].body).toContain("Today's dish: Onion Bajji.");
    expect(ready[0].body).toContain("📍 Location: Office Cafeteria");
    expect(ready[0].body).toContain("Dish is yours. ❤️");
    await ops.setPrepStage(ADMIN, ev, "distribution_completed");
    expect(fake.dump("events")[0].status).toBe("completed");
  });
  it("preparation is locked until collection closes", async () => {
    const ev = await openEvent();
    await rejects(ops.setPrepStage(ADMIN, ev, "preparation_started"), "close collection");
  });
  it("cancelling notifies everyone who joined", async () => {
    const ev = await openEvent();
    await ops.joinEvent(ARUN, ev);
    await ops.setEventStatus(ADMIN, ev, "cancelled");
    expect(fake.dump("notifications").filter((n) => n.type === "event_cancelled").map((n) => n.user_id)).toEqual([ARUN]);
    await ops.setEventStatus(ADMIN, ev, "draft"); // reopen
  });
});

describe("the Onion Bajji example: 20 joined, 16 paid", () => {
  it("shows 16 confirmed portions and ₹480", async () => {
    const ev = await openEvent();
    const pays: string[] = [];
    for (let i = 0; i < 20; i++) { await user(`u-p${i}`, `Person${String.fromCharCode(65 + i)}`); await member(`u-p${i}`); pays.push((await ops.joinEvent(`u-p${i}`, ev)).paymentId); }
    for (let i = 0; i < 16; i++) { await ops.submitPayment(`u-p${i}`, pays[i], `TXN${String(i).padStart(9, "0")}`, null); await ops.verifyPayment(ADMIN, pays[i]); }
    const s = summarize(await listParticipantRows(ev), 30);
    expect([s.joined, s.paid, s.pending, s.confirmed, s.portions]).toEqual([20, 16, 4, 480, 16]);
  });
});

describe("provider webhook application", () => {
  it("applies once, validates amount/currency, and blocks duplicate transactions", async () => {
    const ev = await openEvent();
    const a = (await ops.joinEvent(ARUN, ev)).paymentId, d = (await ops.joinEvent(DEV, ev)).paymentId;
    const ref = (id: string) => fake.dump("payments").find((p) => p.id === id)!.reference as string;
    expect((await ops.applyProviderPayment("e0", "OSC-NOPE", 30, "INR", "x", "T00000001")).error).toBe("unknown_reference");
    expect((await ops.applyProviderPayment("e1", ref(d), 25, "INR", "x", "T00000002")).error).toBe("amount_mismatch");
    expect(fake.dump("payments").find((p) => p.id === d)!.status).toBe("failed");
    expect((await ops.applyProviderPayment("e2", ref(a), 30, "INR", "gw", "T00000003")).ok).toBe(true);
    expect(fake.dump("payments").find((p) => p.id === a)!.status).toBe("paid");
    expect((await ops.applyProviderPayment("e2", ref(a), 30, "INR", "gw", "T00000003")).duplicate).toBe(true);
    await ops.verifyPayment(ADMIN, d); // organizer reconciles the failed one
    expect(fake.dump("payments").find((p) => p.id === d)!.status).toBe("paid");
  });
});

describe("deadline reminders", () => {
  it("reminds unpaid people once", async () => {
    const ev = await openEvent({ collection_deadline: future(0.5), serving_time: future(1) });
    const a = (await ops.joinEvent(ARUN, ev)).paymentId;
    await ops.joinEvent(DEV, ev);
    await ops.verifyPayment(ADMIN, a);
    expect(await ops.sendDeadlineReminders()).toBe(1);
    expect(await ops.sendDeadlineReminders()).toBe(0);
  });
});

describe("demo seed", () => {
  it("creates the flagged Onion Bajji sample and never real-looking payments", async () => {
    const created: string[] = [];
    const r = await seedDemo(fake as never, async (u) => { created.push(u.email); });
    expect(r.events).toBe(4);
    expect(created).toContain("demo-admin@osc.demo");
    const pays = fake.dump("payments").filter((p) => p.event_id === "demo-event-1");
    expect(pays.filter((p) => p.status === "paid")).toHaveLength(16);
    expect(pays).toHaveLength(20);
    expect(fake.dump("payments").every((p) => p.is_demo === true && String(p.reference).startsWith("DEMO-"))).toBe(true);
    expect(fake.dump("events").every((e) => e.is_demo === true)).toBe(true);
    expect((await seedDemo(fake as never, async () => undefined)).events).toBe(0); // idempotent
  });
});

describe("extended lifecycle, approvals, templates, and last-admin guard", () => {
  it("enforces approval workflow when requires_approval is enabled", async () => {
    await member(ORGANIZER, "organizer");
    const id = await ops.createEvent(ORGANIZER, orgId, row({ requires_approval: true }));
    await rejects(ops.setEventStatus(ORGANIZER, id, "open_for_joining"), "requires approval");
    await ops.setEventStatus(ORGANIZER, id, "pending_approval");
    await rejects(ops.setEventStatus(ORGANIZER, id, "approved"), "not allowed");
    await ops.setEventStatus(ADMIN, id, "approved");
    await ops.setEventStatus(ORGANIZER, id, "open_for_joining");
    const logs = fake.dump("activity_logs").filter((l) => l.event_id === id);
    expect(logs.some((l) => l.action === "event.status.approved" && l.actor_id === ADMIN)).toBe(true);
  });

  it("supports free events and waitlist capacity", async () => {
    const id = await openEvent({ is_free: true, contribution_amount: 0, max_participants: 1, waitlist_enabled: true });
    const first = await ops.joinEvent(ARUN, id);
    expect(first.waitlisted).toBe(false);
    expect(fake.dump("payments").find((p) => p.id === first.paymentId)!.status).toBe("paid");
    const second = await ops.joinEvent(DEV, id);
    expect(second.waitlisted).toBe(true);
  });

  it("prevents removing or demoting the last admin", async () => {
    await member(ORGANIZER, "organizer");
    await rejects(ops.removeMember(ORGANIZER, orgId, ADMIN), "not allowed");
    await rejects(ops.changeMemberRole(ADMIN, orgId, ADMIN, "participant"), "cannot change your own role");
  });

  it("creates and deletes event templates", async () => {
    const id = await openEvent();
    const tplId = await ops.createEventTemplate(ADMIN, orgId, id, "Friday Bajji");
    expect(fake.dump("event_templates")).toHaveLength(1);
    await ops.deleteEventTemplate(ADMIN, orgId, tplId);
    expect(fake.dump("event_templates")).toHaveLength(0);
  });
});

describe("participant registration, waitlist, attendance, and distribution", () => {
  it("auto-promotes waitlisted participant when a joined participant cancels", async () => {
    const id = await openEvent({ max_participants: 1, waitlist_enabled: true, waitlist_auto_promote: true });
    await ops.joinEvent(ARUN, id, { dietary_preference: "vegetarian", allergies: "Peanuts" });
    await ops.joinEvent(DEV, id, { dietary_preference: "vegan" });

    const devPart = fake.dump("participants").find((p) => p.id === `${id}_${DEV}`)!;
    expect(devPart.status).toBe("waitlisted");
    expect(devPart.waitlist_position).toBe(1);

    await ops.leaveEvent(ARUN, id);
    const promoted = fake.dump("participants").find((p) => p.id === `${id}_${DEV}`)!;
    expect(promoted.status).toBe("joined");
    expect(promoted.waitlist_position).toBeNull();
    expect(fake.dump("notifications").some((n) => n.type === "waitlist_promoted" && n.user_id === DEV)).toBe(true);
  });

  it("enforces registration approval when configured and allows manager on-behalf registration", async () => {
    const id = await openEvent({ registration_requires_approval: true });
    const selfReg = await ops.joinEvent(ARUN, id);
    expect(selfReg.pendingApproval).toBe(true);
    await ops.approveParticipant(ADMIN, `${id}_${ARUN}`);
    expect(fake.dump("participants").find((p) => p.id === `${id}_${ARUN}`)!.status).toBe("joined");

    const mgrReg = await ops.joinEvent(DEV, id, { byManager: ADMIN });
    expect(mgrReg.pendingApproval).toBe(false);
    expect(fake.dump("participants").find((p) => p.id === `${id}_${DEV}`)!.status).toBe("joined");
  });

  it("prevents duplicate check-ins unless corrected and tracks distribution", async () => {
    const id = await openEvent();
    const { paymentId } = await ops.joinEvent(ARUN, id);
    const ref = fake.dump("payments").find((p) => p.id === paymentId)!.reference as string;

    await ops.checkInByCode(ADMIN, id, ref);
    await rejects(ops.markAttendance(ADMIN, `${id}_${ARUN}`, "checked_in"), "already checked in");
    await ops.markAttendance(ADMIN, `${id}_${ARUN}`, "absent", { correction: true, note: "Marked by mistake" });
    expect(fake.dump("participants").find((p) => p.id === `${id}_${ARUN}`)!.attendance_history).toHaveLength(2);

    await ops.markDistribution(ADMIN, `${id}_${ARUN}`, "distributed");
    expect(fake.dump("participants").find((p) => p.id === `${id}_${ARUN}`)!.distribution_status).toBe("distributed");
  });
});

describe("org-level UTR protection, submission history, and independent refund workflow", () => {
  it("blocks duplicate UTR across events in the same organization and preserves submission history", async () => {
    const ev1 = await openEvent();
    const ev2 = await openEvent();
    const p1 = (await ops.joinEvent(ARUN, ev1)).paymentId;
    const p2 = (await ops.joinEvent(DEV, ev2)).paymentId;

    await ops.submitPayment(ARUN, p1, "402188773311", null);
    const dup = await ops.submitPayment(DEV, p2, "402188773311", null);
    expect(dup.ok).toBe(false);
    expect(dup.error).toContain("organization");

    await ops.rejectPayment(ADMIN, p1, "Screenshot unclear", true);
    expect(fake.dump("notifications").some((n) => n.type === "payment_resubmission_requested" && n.user_id === ARUN)).toBe(true);
    await ops.submitPayment(ARUN, p1, "998877665544", null);
    const payDoc = fake.dump("payments").find((p) => p.id === p1)!;
    expect((payDoc.submission_history as unknown[]).length).toBe(3);
  });

  it("enforces independent refund request, approval, processing, and completion", async () => {
    const ev = await openEvent();
    const p1 = (await ops.joinEvent(ARUN, ev)).paymentId;
    await ops.submitPayment(ARUN, p1, "112233445566", null);
    await ops.verifyPayment(ADMIN, p1);

    await member(ORGANIZER, "organizer");
    const refundId = await ops.requestRefund(ORGANIZER, p1, 30, "Event overcharged");
    expect(fake.dump("payments").find((p) => p.id === p1)!.status).toBe("paid"); // not refunded until completed
    await rejects(ops.approveRefund(ORGANIZER, refundId), "not allowed"); // admin approval required
    await ops.approveRefund(ADMIN, refundId);
    await rejects(ops.processRefund(ORGANIZER, refundId), "not allowed");
    await ops.processRefund(ADMIN, refundId);
    await ops.completeRefund(ADMIN, refundId, "REFUND-UTR-001");

    expect(fake.dump("payments").find((p) => p.id === p1)!.status).toBe("refunded");
    expect(fake.dump("refunds").find((r) => r.id === refundId)!.status).toBe("completed");
    expect(fake.dump("notifications").some((n) => n.type === "refund_completed" && n.user_id === ARUN)).toBe(true);
  });
});

describe("food inventory, recipe scaling, purchasing, and readiness gate", () => {
  it("scales recipe ingredients against inventory and blocks snacks_ready until mandatory checklists are done", async () => {
    const ingId = await ops.upsertIngredient(ADMIN, orgId, {
      name: "Gram flour",
      category: "Dry goods",
      unit: "g",
      available_qty: 2000,
      min_stock_level: 500,
      estimated_unit_price: 0.1,
      supplier: "Metro",
    });

    const recipeId = await ops.createRecipe(ADMIN, orgId, {
      name: "Onion Bajji",
      category: "snacks",
      servings: 10,
      prep_time_minutes: 30,
      ingredients: [{ ingredient_id: ingId, name: "Gram flour", quantity: 0.5, unit: "kg" }],
    });

    const ev = await openEvent();
    await ops.applyRecipeToEvent(ADMIN, ev, recipeId, 100);
    const items = fake.dump("purchase_items").filter((i) => i.event_id === ev);
    expect(items).toHaveLength(1);
    expect(items[0].calculated_qty).toBe(5);
    expect(items[0].available_qty).toBe(2);
    expect(items[0].shortage_qty).toBe(3);
    expect(items[0].status).toBe("planned");

    await ops.updatePurchaseItem(ADMIN, ev, items[0].id, { status: "purchased", actual_cost: 320 });
    expect(fake.dump("purchase_items").find((i) => i.id === items[0].id)!.status).toBe("purchased");

    await ops.setEventStatus(ADMIN, ev, "collection_closed");
    await ops.setPrepStage(ADMIN, ev, "preparation_started");
    await ops.seedDefaultChecklists(ADMIN, ev);

    await rejects(ops.setPrepStage(ADMIN, ev, "snacks_ready"), "mandatory checklist");
    for (const c of fake.dump("prep_checklists").filter((x) => x.event_id === ev && x.mandatory)) {
      await ops.toggleChecklistItem(ADMIN, c.id, true);
    }
    await expect(ops.setPrepStage(ADMIN, ev, "snacks_ready")).resolves.toBeUndefined();
  });
});

describe("expense management, controlled editing, approval, and reimbursements", () => {
  it("enforces controlled editing, separate approval/reimbursement, and partial/full payouts", async () => {
    await member(ORGANIZER, "organizer");
    const ev = await openEvent();
    const expId = await ops.createExpenseRecord(ORGANIZER, orgId, {
      event_id: ev,
      category: "ingredients",
      description: "Onions and oil",
      amount: 300,
      purchase_date: "2026-12-09",
      payment_method: "upi",
      paid_by: ORGANIZER,
      asDraft: true,
    });

    await ops.editExpenseRecord(ORGANIZER, orgId, expId, {
      category: "ingredients",
      description: "Onions, oil, and spices",
      amount: 350,
      purchase_date: "2026-12-09",
      payment_method: "upi",
      paid_by: ORGANIZER,
    });
    await ops.submitExpenseForApproval(ORGANIZER, orgId, expId);
    await rejects(ops.approveExpense(ORGANIZER, orgId, expId), "not allowed");
    await ops.approveExpense(ADMIN, orgId, expId);

    const approved = fake.dump("expenses").find((x) => x.id === expId)!;
    expect(approved.approval_status).toBe("approved");
    expect(approved.payment_status).toBe("unpaid"); // approval never implies paid

    await rejects(
      ops.editExpenseRecord(ORGANIZER, orgId, expId, {
        category: "ingredients",
        description: "Tamper",
        amount: 999,
        purchase_date: "2026-12-09",
        payment_method: "upi",
        paid_by: ORGANIZER,
      }),
      "only organization admins",
    );

    await ops.recordReimbursement(ADMIN, orgId, expId, 200, "PAYOUT-1", "2026-12-09");
    expect(fake.dump("expenses").find((x) => x.id === expId)!.payment_status).toBe("partially_reimbursed");

    await ops.recordReimbursement(ADMIN, orgId, expId, 150, "PAYOUT-2", "2026-12-09");
    const settled = fake.dump("expenses").find((x) => x.id === expId)!;
    expect(settled.payment_status).toBe("paid");
    expect(settled.approval_status).toBe("paid");
    await rejects(
      ops.editExpenseRecord(ADMIN, orgId, expId, {
        category: "ingredients",
        description: "Edit settled",
        amount: 400,
        purchase_date: "2026-12-09",
        payment_method: "upi",
        paid_by: ORGANIZER,
      }),
      "settled expenses cannot be edited",
    );
  });
});

describe("event financial settlement and closure", () => {
  it("preserves versioned settlement history, enforces closure blockers, and locks after closure", async () => {
    await member(ORGANIZER, "organizer");
    const ev = await openEvent();
    const p1 = (await ops.joinEvent(ARUN, ev)).paymentId;
    await ops.submitPayment(ARUN, p1, "776655443322", null);

    await rejects(ops.saveSettlementReview(ORGANIZER, ev, { status: "in_progress", notes: "Unauthorized" }), "not allowed");
    const v1 = await ops.saveSettlementReview(ADMIN, ev, { status: "in_progress", notes: "Waiting on verification" });
    expect(v1.version).toBe(1);

    await rejects(ops.finalizeAndCloseSettlement(ADMIN, ev, {}), "awaiting verification");
    await ops.verifyPayment(ADMIN, p1);

    const expId = await ops.createExpenseRecord(ORGANIZER, orgId, {
      event_id: ev,
      category: "ingredients",
      description: "Flour",
      amount: 20,
      purchase_date: "2026-12-09",
      payment_method: "cash",
      paid_by: ORGANIZER,
    });
    await ops.approveExpense(ADMIN, orgId, expId);

    // Unpaid approved obligation requires documented exception
    await rejects(ops.finalizeAndCloseSettlement(ADMIN, ev, {}), "exception reason");
    await rejects(ops.finalizeAndCloseSettlement(ORGANIZER, ev, { exception_reason: "Will settle next week" }), "not allowed");

    const closed = await ops.finalizeAndCloseSettlement(ADMIN, ev, {
      notes: "Reconciled with cash box",
      exception_reason: "Organizer reimbursement scheduled for Friday",
    });
    expect(closed.version).toBe(2);
    expect(closed.status).toBe("closed");
    expect(fake.dump("event_settlements")).toHaveLength(2);

    await rejects(ops.saveSettlementReview(ADMIN, ev, { status: "in_progress" }), "already closed");
  });
});

describe("roles, configurable approval hierarchy, org settings, and invite resend", () => {
  it("enforces configurable approval hierarchy and prevents privilege escalation", async () => {
    await member(ORGANIZER, "organizer");
    await rejects(ops.changeMemberRole(ORGANIZER, orgId, ORGANIZER, "admin"), "cannot change your own role");
    await rejects(ops.changeMemberRole(ADMIN, orgId, ORGANIZER, "owner"), "only organization owners");

    await ops.updateOrganizationSettings(ADMIN, orgId, {
      name: "Acme Updated",
      timezone: "UTC",
      default_currency: "USD",
      date_format: "YYYY-MM-DD",
      approval_hierarchy: {
        event_approval_roles: ["owner", "admin", "organizer"],
        expense_approval_roles: ["owner", "admin", "finance_manager"],
        refund_approval_roles: ["owner", "admin", "finance_manager"],
        settlement_approval_roles: ["owner", "admin", "finance_manager"],
      },
    });

    const ev = await ops.createEvent(ORGANIZER, orgId, row({ requires_approval: true }));
    await ops.setEventStatus(ORGANIZER, ev, "pending_approval");
    await expect(ops.setEventStatus(ORGANIZER, ev, "approved")).resolves.toBeUndefined();
  });

  it("resends pending invitations with a fresh token", async () => {
    const t1 = await ops.createInvitation(ADMIN, orgId, "olga@x.test", "finance_manager");
    const invId = fake.dump("invitations")[0].id;
    const t2 = await ops.resendInvitation(ADMIN, orgId, invId);
    expect(t2).not.toBe(t1);
    await rejects(ops.acceptInvitation(ORGANIZER, t1), "invalid");
    await expect(ops.acceptInvitation(ORGANIZER, t2)).resolves.toBe(orgId);
    expect(await ops.getRole(orgId, ORGANIZER)).toBe("finance_manager");
  });
});
