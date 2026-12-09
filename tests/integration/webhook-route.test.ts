import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "../helpers/fake-firestore";

const fake = new FakeFirestore();
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => fake, adminAuth: () => ({}), adminBucket: () => ({}) }));
vi.mock("@/lib/utils/rate-limit", () => ({ rateLimit: async () => ({ ok: true, retryAfterSec: 0 }), clientIp: (headers: Headers) => headers.get("x-forwarded-for") ?? "test" }));

import { POST } from "@/app/api/webhooks/payments/route";
import * as ops from "@/lib/db/ops";
import { signPayload } from "@/lib/payments/webhook";

const ADMIN = "webhook-admin";
let orgId = "";

async function setupPayment() {
  orgId = await ops.createOrganization(ADMIN, "Webhook Office");
  await fake.collection("users").doc("webhook-user").set({ full_name: "Taylor", email: "taylor@example.test", is_super_admin: false });
  await fake.collection("memberships").doc(`${orgId}_webhook-user`).set({ org_id: orgId, user_id: "webhook-user", role: "participant" });
  const eventId = await ops.createEvent(ADMIN, orgId, {
    title: "Test snacks", dish_name: "Poha", dish_description: null, event_date: "2026-12-10", contribution_amount: 30, currency: "INR",
    collection_deadline: new Date(Date.now() + 3600_000).toISOString(), serving_time: new Date(Date.now() + 7200_000).toISOString(),
    location: "Office", max_participants: null, organizer_id: ADMIN, description: null, special_instructions: null,
    visibility: "organization", payment_method: "automated",
  });
  await ops.setEventStatus(ADMIN, eventId, "open_for_joining");
  const paymentId = (await ops.joinEvent("webhook-user", eventId)).paymentId;
  return fake.dump("payments").find((p) => p.id === paymentId)!;
}

function request(body: string, signature: string, ip: string) {
  return new Request("http://localhost/api/webhooks/payments", {
    method: "POST", headers: { "content-type": "application/json", "x-signature": signature, "x-forwarded-for": ip }, body,
  });
}

describe("payment webhook route", () => {
  beforeEach(async () => {
    process.env.PAYMENT_PROVIDER = "generic-hmac";
    process.env.PAYMENT_WEBHOOK_SECRET = "whsec_integration_test";
    for (const col of ["users", "organizations", "memberships", "org_admin_guards", "events", "participants", "payments", "txn_locks", "webhook_events", "counters", "notifications", "activity_logs", "payment_settings"])
      for (const doc of fake.dump(col)) await fake.collection(col).doc(doc.id).delete();
    await fake.collection("users").doc(ADMIN).set({ full_name: "Admin", email: "admin@example.test", is_super_admin: false });
  });

  it("rejects an invalid signature before storing any event", async () => {
    const response = await POST(request("{}", "00".repeat(32), `198.51.100.${Math.floor(Math.random() * 200) + 1}`));
    expect(response.status).toBe(401);
    expect(fake.dump("webhook_events")).toHaveLength(0);
  });

  it("processes a valid webhook and acknowledges the duplicate as already processed", async () => {
    const payment = await setupPayment();
    const body = JSON.stringify({ id: "evt-route-1", type: "payment.succeeded", reference: payment.reference, amount: 30, currency: "INR", transaction_id: "ROUTETXN0001" });
    const sig = signPayload(body, process.env.PAYMENT_WEBHOOK_SECRET!);
    const ip = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
    const responses = await Promise.all([POST(request(body, sig, ip)), POST(request(body, sig, ip))]);
    const response = responses.find((r) => r.status === 200)!;
    const concurrent = responses.find((r) => r.status === 503)!;
    expect(response).toBeTruthy();
    expect(await response.json()).toMatchObject({ ok: true, outcome: "processed" });
    expect(concurrent).toBeTruthy();
    expect(fake.dump("payments").find((p) => p.id === payment.id)).toMatchObject({ status: "paid", verification_source: "provider", provider_transaction_id: "ROUTETXN0001" });
    const duplicate = await POST(request(body, sig, ip));
    expect(duplicate.status).toBe(200);
    expect(await duplicate.json()).toMatchObject({ ok: true, duplicate: true });
    expect(fake.dump("webhook_events")).toHaveLength(1);
    expect(fake.dump("webhook_events")[0]).toMatchObject({ processing_status: "processed", attempt_count: 1, payment_id: payment.id });
  });
});
