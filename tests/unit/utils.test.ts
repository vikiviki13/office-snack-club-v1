import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { csvEscape, formatMoney, isoToZonedInput, zonedInputToIso, formatTime } from "@/lib/utils/format";
import { clientIp, rateLimit } from "@/lib/utils/rate-limit";
import { can, isManager } from "@/lib/permissions";
import { safeNext } from "@/lib/auth-paths";

describe("formatting", () => {
  it("formats rupees", () => {
    expect(formatMoney(30)).toContain("30");
    expect(formatMoney(30)).toContain("₹");
    expect(formatMoney(30)).toContain("INR");
    expect(formatMoney(30, "USD")).toContain("USD");
    expect(formatMoney(1234, "JPY")).toContain("¥");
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
  const counts = new Map<string, { count: number; resetAt: number }>();
  beforeEach(() => {
    counts.clear();
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.test");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    vi.stubGlobal("fetch", vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const cmd = JSON.parse(String(init?.body)) as string[];
      const key = cmd[3], windowMs = Number(cmd[4]), now = Date.now();
      let bucket = counts.get(key);
      if (!bucket || bucket.resetAt <= now) { bucket = { count: 0, resetAt: now + windowMs }; counts.set(key, bucket); }
      bucket.count++;
      return new Response(JSON.stringify({ result: [bucket.count, bucket.resetAt - now] }), { status: 200 });
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });
  it("allows requests up to the limit and blocks further requests with a retry delay", async () => {
    for (let i = 0; i < 3; i++) expect((await rateLimit("k", 3, 1000)).ok).toBe(true);
    const blocked = await rateLimit("k", 3, 1000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
  });
  it("allows requests after the shared window expires", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T00:00:00Z"));
    expect((await rateLimit("k", 1, 1000)).ok).toBe(true);
    expect((await rateLimit("k", 1, 1000)).ok).toBe(false);
    vi.advanceTimersByTime(1001);
    expect((await rateLimit("k", 1, 1000)).ok).toBe(true);
  });
  it("fails closed when configuration or the shared store is unavailable", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    expect(await rateLimit("k", 2, 1000)).toMatchObject({ ok: false, unavailable: true });
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.test");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await rateLimit("k", 2, 1000)).toMatchObject({ ok: false, unavailable: true });
  });
  it("uses the final proxy-added forwarded address", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "spoofed, client, proxy" }))).toBe("proxy");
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
