import { describe, expect, it } from "vitest";
import { buildUpiUri, isValidTxnRef, isValidVpa, normalizeTxnRef } from "@/lib/payments/upi";
import { signPayload, verifyHmacSignature, webhookEventSchema } from "@/lib/payments/webhook";
import { getProvider } from "@/lib/payments/provider";

describe("UPI intent", () => {
  const base = { payeeVpa: "snacks@okbank", payeeName: "Snack Club", amount: 30, note: "Onion Bajji OSC-2026-001-ARUN", reference: "OSC-2026-001-ARUN" };
  it("builds a upi://pay link with amount, payee and reference", () => {
    const uri = buildUpiUri(base);
    expect(uri.startsWith("upi://pay?")).toBe(true);
    expect(uri).toContain("pa=snacks%40okbank");
    expect(uri).toContain("am=30.00");
    expect(uri).toContain("cu=INR");
    expect(uri).toContain("tr=OSC-2026-001-ARUN");
    expect(uri).toContain("tn=Onion%20Bajji"); // %20, not +
  });
  it("refuses invalid payee or amount instead of drawing a broken QR", () => {
    expect(() => buildUpiUri({ ...base, payeeVpa: "not a vpa" })).toThrow();
    expect(() => buildUpiUri({ ...base, amount: 0 })).toThrow();
    expect(() => buildUpiUri({ ...base, amount: -5 })).toThrow();
    expect(() => buildUpiUri({ ...base, amount: Number.NaN })).toThrow();
  });
  it("validates VPAs", () => {
    expect(isValidVpa("name@okhdfcbank")).toBe(true);
    expect(isValidVpa("9876543210@ybl")).toBe(true);
    expect(isValidVpa("bad@")).toBe(false);
    expect(isValidVpa("@bank")).toBe(false);
  });
  it("normalises and validates transaction references like the database does", () => {
    expect(normalizeTxnRef(" 4021 8877 3311 ")).toBe("402188773311");
    expect(isValidTxnRef("402188773311")).toBe(true);
    expect(isValidTxnRef("abc")).toBe(false);
    expect(isValidTxnRef("12345!6789")).toBe(false);
  });
});

describe("webhook signatures", () => {
  const secret = "whsec_test_secret_value";
  const body = JSON.stringify({ id: "evt_1", type: "payment.succeeded", reference: "OSC-2026-001-ARUN", amount: 30, currency: "INR", transaction_id: "402188773311" });
  it("accepts a correct signature, with or without the sha256= prefix", () => {
    const sig = signPayload(body, secret);
    expect(verifyHmacSignature(body, sig, secret)).toBe(true);
    expect(verifyHmacSignature(body, `sha256=${sig}`, secret)).toBe(true);
  });
  it("rejects tampered bodies, wrong secrets, malformed or missing signatures", () => {
    const sig = signPayload(body, secret);
    expect(verifyHmacSignature(body.replace("30", "3"), sig, secret)).toBe(false);
    expect(verifyHmacSignature(body, sig, "other")).toBe(false);
    expect(verifyHmacSignature(body, "zz", secret)).toBe(false);
    expect(verifyHmacSignature(body, null, secret)).toBe(false);
    expect(verifyHmacSignature(body, sig, "")).toBe(false);
  });
  it("validates the normalised payload", () => {
    expect(webhookEventSchema.safeParse(JSON.parse(body)).success).toBe(true);
    expect(webhookEventSchema.safeParse({ ...JSON.parse(body), amount: -1 }).success).toBe(false);
    expect(webhookEventSchema.safeParse({ ...JSON.parse(body), type: "payment.failed" }).success).toBe(false);
  });
  it("manual provider never accepts webhooks", () => {
    const p = getProvider("manual");
    expect(p.mode).toBe("manual");
    expect(p.verifyWebhook(body, new Headers({ "x-signature": signPayload(body, secret) })).valid).toBe(false);
  });
  it("generic provider verifies end to end", () => {
    process.env.PAYMENT_WEBHOOK_SECRET = secret;
    const r = getProvider("generic-hmac").verifyWebhook(body, new Headers({ "x-signature": signPayload(body, secret) }));
    expect(r.valid).toBe(true);
    expect(r.event?.reference).toBe("OSC-2026-001-ARUN");
    expect(getProvider("generic-hmac").verifyWebhook(body, new Headers({ "x-signature": "00".repeat(32) })).valid).toBe(false);
  });
});
