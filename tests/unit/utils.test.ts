import { beforeEach, describe, expect, it } from "vitest";
import { csvEscape, formatMoney, isoToZonedInput, zonedInputToIso, formatTime } from "@/lib/utils/format";
import { rateLimit, resetRateLimits } from "@/lib/utils/rate-limit";
import { can, isManager } from "@/lib/permissions";
import { safeNext } from "@/lib/auth-paths";

describe("formatting", () => {
  it("formats rupees", () => {
    expect(formatMoney(30)).toContain("30");
    expect(formatMoney(30)).toContain("₹");
    expect(formatMoney(480.5)).toContain("480.50");
  });
  it("converts IST wall-clock input to UTC and back", () => {
    expect(zonedInputToIso("2026-12-04T16:45")).toBe("2026-12-04T11:15:00.000Z");
    expect(isoToZonedInput("2026-12-04T11:15:00.000Z")).toBe("2026-12-04T16:45");
    expect(formatTime("2026-12-04T11:15:00.000Z")).toBe("4:45 PM");
  });
  it("neutralises CSV formula injection and quotes commas", () => {
    expect(csvEscape("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvEscape("a,b")).toBe("\"a,b\"");
    expect(csvEscape(null)).toBe("");
  });
});

describe("rate limiter", () => {
  beforeEach(() => resetRateLimits());
  it("blocks after the limit and recovers after the window", () => {
    for (let i = 0; i < 3; i++) expect(rateLimit("k", 3, 1000, 0).ok).toBe(true);
    expect(rateLimit("k", 3, 1000, 10).ok).toBe(false);
    expect(rateLimit("k", 3, 1000, 1500).ok).toBe(true);
  });
});

describe("permissions (UI layer)", () => {
  it("participants cannot manage anything", () => {
    for (const cap of ["event.create", "payment.verify", "member.invite", "expense.manage"] as const) expect(can("participant", cap)).toBe(false);
  });
  it("organizers manage events and payments but not members", () => {
    expect(can("organizer", "payment.verify")).toBe(true);
    expect(can("organizer", "member.manage")).toBe(false);
    expect(can("admin", "member.manage")).toBe(true);
    expect(isManager("organizer")).toBe(true);
    expect(isManager("participant")).toBe(false);
    expect(isManager("participant", true)).toBe(true);
  });
});

describe("redirect safety", () => {
  it("only allows same-site relative paths", () => {
    expect(safeNext("/events/1")).toBe("/events/1");
    expect(safeNext("//evil.com")).toBe("/dashboard");
    expect(safeNext("https://evil.com")).toBe("/dashboard");
    expect(safeNext("/\\evil.com")).toBe("/dashboard");
    expect(safeNext(null)).toBe("/dashboard");
  });
});
