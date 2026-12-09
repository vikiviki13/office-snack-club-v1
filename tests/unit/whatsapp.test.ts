import { describe, expect, it } from "vitest";
import { inviteMessage, snackReadyMessage, waLink, paymentReminderMessage } from "@/lib/whatsapp/links";

const ev = { dish_name: "Onion Bajji", contribution_amount: 30, currency: "INR", serving_time: "2026-12-04T11:15:00Z", location: "Office Cafeteria", collection_deadline: "2026-12-04T10:30:00Z" };

describe("WhatsApp links", () => {
  it("encodes the message and strips non-digits from phone numbers", () => {
    const link = waLink("Hello & welcome\nline 2", "+91 98765-43210");
    expect(link.startsWith("https://wa.me/919876543210?text=")).toBe(true);
    expect(link).toContain("Hello%20%26%20welcome%0Aline%202");
  });
  it("works without a phone (user picks the chat)", () => {
    expect(waLink("hi")).toBe("https://wa.me/?text=hi");
  });
  it("invitation message follows the product copy and includes the link", () => {
    const m = inviteMessage(ev, "https://x.test/e/abc", "Asia/Kolkata");
    expect(m).toContain("🥘 OFFICE SNACK CLUB");
    expect(m).toContain("Today's dish: Onion Bajji");
    expect(m).toContain("₹30 INR per person");
    expect(m).toContain("4:45 PM");
    expect(m).toContain("https://x.test/e/abc");
    expect(m.trim().endsWith("Dish is yours. ❤️")).toBe(true);
  });
  it("snack-ready message follows the product copy", () => {
    const m = snackReadyMessage(ev, "Asia/Kolkata");
    expect(m).toContain("🥘 SNACKS ARE READY!");
    expect(m).toContain("📍 Location: Office Cafeteria.");
    expect(m).toContain("🕓 Time: 4:45 PM.");
  });
  it("reminder mentions deadline", () => {
    expect(paymentReminderMessage(ev, "Arun", "https://x.test/pay/1", "Asia/Kolkata")).toContain("before 4:00 PM");
  });
});
