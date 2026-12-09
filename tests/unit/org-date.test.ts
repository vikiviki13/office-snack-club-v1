import { describe, expect, it } from "vitest";
import { addCalendarDays, classifyEventDate, dateKeyInTimeZone } from "@/lib/utils/org-date";
import { formatDate, isoToZonedInput, zonedInputToIso } from "@/lib/utils/format";

describe("organization calendar dates", () => {
  it("filters by organization timezone instead of UTC or the host timezone", () => {
    const beforeMidnight = new Date("2026-12-31T18:29:59.999Z");
    const midnight = new Date("2026-12-31T18:30:00.000Z");
    expect(dateKeyInTimeZone(beforeMidnight, "Asia/Kolkata")).toBe("2026-12-31");
    expect(classifyEventDate("2026-12-31", beforeMidnight, "Asia/Kolkata")).toBe("today");
    expect(classifyEventDate("2027-01-01", beforeMidnight, "Asia/Kolkata")).toBe("upcoming");
    expect(dateKeyInTimeZone(midnight, "Asia/Kolkata")).toBe("2027-01-01");
    expect(classifyEventDate("2026-12-31", midnight, "Asia/Kolkata")).toBe("past");
    expect(classifyEventDate("2027-01-01", midnight, "Asia/Kolkata")).toBe("today");
  });

  it("handles another zone's midnight and month/year rollover", () => {
    const laMidnight = new Date("2026-01-01T08:00:00.000Z");
    expect(dateKeyInTimeZone(new Date(laMidnight.getTime() - 1), "America/Los_Angeles")).toBe("2025-12-31");
    expect(classifyEventDate("2026-01-01", laMidnight, "America/Los_Angeles")).toBe("today");
    expect(addCalendarDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addCalendarDays("2027-01-01", -1)).toBe("2026-12-31");
  });

  it("keeps event_date as a local calendar date when formatting", () => {
    expect(formatDate("2026-01-01", "America/Los_Angeles")).toContain("1 Jan, 2026");
  });

  it("converts wall time using the correct DST offset and rejects a skipped time", () => {
    expect(zonedInputToIso("2026-03-08T03:30", "America/New_York")).toBe("2026-03-08T07:30:00.000Z");
    expect(() => zonedInputToIso("2026-03-08T02:30", "America/New_York")).toThrow(/daylight-saving/);
    // Repeated fall-back wall times consistently resolve to the earlier instant.
    expect(zonedInputToIso("2026-11-01T01:30", "America/New_York")).toBe("2026-11-01T05:30:00.000Z");
    expect(isoToZonedInput("2026-03-08T07:30:00.000Z", "America/New_York")).toBe("2026-03-08T03:30");
  });
});
