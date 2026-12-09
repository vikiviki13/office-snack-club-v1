import { describe, expect, it } from "vitest";
import { eventSchema, expenseSchema, paymentSettingsSchema, registerSchema, submitPaymentSchema } from "@/lib/validations";

const event = {
  title: "Friday snacks", dish_name: "Onion Bajji", event_date: "2026-12-04", contribution_amount: "30", currency: "INR",
  collection_deadline: "2026-12-04T16:00", serving_time: "2026-12-04T16:45", location: "Office Cafeteria", max_participants: "",
  organizer_id: "11111111-1111-4111-8111-111111111111", visibility: "organization", payment_method: "manual",
};

describe("event validation", () => {
  it("accepts the default example and defaults to ₹30 INR", () => {
    const r = eventSchema.safeParse(event);
    expect(r.success).toBe(true);
    if (r.success) { expect(r.data.contribution_amount).toBe(30); expect(r.data.max_participants).toBeNull(); }
  });
  it("rejects serving before the collection deadline", () => {
    expect(eventSchema.safeParse({ ...event, serving_time: "2026-12-04T15:00" }).success).toBe(false);
  });
  it("rejects bad amounts and unknown enums", () => {
    expect(eventSchema.safeParse({ ...event, contribution_amount: "0" }).success).toBe(false);
    expect(eventSchema.safeParse({ ...event, contribution_amount: "abc" }).success).toBe(false);
    expect(eventSchema.safeParse({ ...event, visibility: "public" }).success).toBe(false);
    expect(eventSchema.safeParse({ ...event, max_participants: "-3" }).success).toBe(false);
  });
});

describe("other validation", () => {
  it("enforces password strength and normalises email", () => {
    expect(registerSchema.safeParse({ full_name: "Arun K", email: "ARUN@Example.com", password: "abcdefgh" }).success).toBe(false);
    const ok = registerSchema.safeParse({ full_name: "Arun K", email: "ARUN@Example.com", password: "snacks2026" });
    expect(ok.success && ok.data.email).toBe("arun@example.com");
  });
  it("validates transaction references, Firestore IDs, and UPI settings", () => {
    expect(submitPaymentSchema.safeParse({ payment_id: "a1b2c3d4e5f6a7b8c9d0", txn_ref: "42" }).success).toBe(false);
    expect(submitPaymentSchema.safeParse({ payment_id: "a1b2c3d4e5f6a7b8c9d0", txn_ref: "4021 8877 3311" }).success).toBe(true);
    expect(submitPaymentSchema.safeParse({ payment_id: "demo-pay-1-1", txn_ref: "4021 8877 3311" }).success).toBe(true);
    expect(paymentSettingsSchema.safeParse({ upi_id: "nope", payee_name: "", preferred_method: "manual" }).success).toBe(false);
    expect(paymentSettingsSchema.safeParse({ upi_id: "", payee_name: "", preferred_method: "manual" }).success).toBe(true);
  });
  it("validates expenses with Firestore IDs and Firebase UIDs", () => {
    const base = { event_id: "a1b2c3d4e5f6a7b8c9d0", category: "ingredients", description: "Flour", amount: "210.50", purchase_date: "2026-12-04", paid_by: "firebaseUid1234567890" };
    expect(expenseSchema.safeParse(base).success).toBe(true);
    expect(expenseSchema.safeParse({ ...base, amount: "-1" }).success).toBe(false);
  });
});
