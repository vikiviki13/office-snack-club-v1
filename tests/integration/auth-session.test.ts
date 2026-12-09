import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "../helpers/fake-firestore";

const fake = new FakeFirestore();
const authMocks = vi.hoisted(() => ({ verifyIdToken: vi.fn(), createSessionCookie: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => fake,
  adminAuth: () => authMocks,
  adminBucket: () => ({}),
}));

import { POST } from "@/app/api/auth/session/route";

function request(data: Record<string, unknown>) {
  return new Request("http://localhost/api/auth/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
}

describe("auth session profile persistence", () => {
  beforeEach(async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.test");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "token");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ result: [1, 60000] }) }));
    authMocks.verifyIdToken.mockReset().mockResolvedValue({ uid: "firebase-user-1", email: "person@example.test", auth_time: Date.now() / 1000, email_verified: true });
    authMocks.createSessionCookie.mockReset().mockResolvedValue("session-cookie");
    for (const doc of fake.dump("users")) await fake.collection("users").doc(doc.id).delete();
  });

  it("persists the submitted phone when the Firebase sign-up session is immediate", async () => {
    const response = await POST(request({ idToken: "verified-id-token-immediate", fullName: "Riley Person", phone: "+919876543210" }));
    expect(response.status).toBe(200);
    expect(fake.dump("users")).toHaveLength(1);
    expect(fake.dump("users")[0]).toMatchObject({ id: "firebase-user-1", full_name: "Riley Person", email: "person@example.test", phone: "+919876543210" });
    expect(response.headers.get("set-cookie")).toContain("osc_session");
  });

  it("persists registration details when email confirmation is enabled and tolerates a retry", async () => {
    authMocks.verifyIdToken.mockResolvedValue({ uid: "firebase-user-1", email: "person@example.test", auth_time: Date.now() / 1000, email_verified: false });
    const first = await POST(request({ idToken: "verified-id-token-pending", fullName: "Riley Person", phone: "+919876543210" }));
    expect(first.status).toBe(200);
    // A later confirmed sign-in retries profile setup with changed client input; the first saved profile stays authoritative.
    authMocks.verifyIdToken.mockResolvedValue({ uid: "firebase-user-1", email: "person@example.test", auth_time: Date.now() / 1000, email_verified: true });
    const retry = await POST(request({ idToken: "verified-id-token-confirmed", fullName: "Someone Else", phone: "+14155550123", uid: "victim-user" }));
    expect(retry.status).toBe(200);
    expect(fake.dump("users")).toHaveLength(1);
    expect(fake.dump("users")[0]).toMatchObject({ id: "firebase-user-1", full_name: "Riley Person", phone: "+919876543210" });
    expect(fake.dump("users").some((user) => user.id === "victim-user")).toBe(false);
  });

  it("rejects invalid phone numbers before writing a profile", async () => {
    const response = await POST(request({ idToken: "verified-id-token-invalid", fullName: "Riley Person", phone: "not-a-phone" }));
    expect(response.status).toBe(400);
    expect(fake.dump("users")).toHaveLength(0);
  });

  it("fills a missing phone once for the authenticated profile without changing its name", async () => {
    await fake.collection("users").doc("firebase-user-1").set({ full_name: "Existing Name", email: "person@example.test", phone: null, is_super_admin: false });
    const response = await POST(request({ idToken: "verified-id-token-phone-recovery", fullName: "Attacker Name", phone: "+919876543210" }));
    expect(response.status).toBe(200);
    expect(fake.dump("users")).toHaveLength(1);
    expect(fake.dump("users")[0]).toMatchObject({ full_name: "Existing Name", phone: "+919876543210" });
  });
});
