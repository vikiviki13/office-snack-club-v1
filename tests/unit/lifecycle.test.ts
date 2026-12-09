import { describe, expect, it } from "vitest";
import { eventLifecycle } from "@/features/events/lifecycle";

describe("event lifecycle progress", () => {
  it("marks finished work, current work, and the next stage from persisted status", () => {
    const steps = eventLifecycle("preparation_started", [
      { action: "event.status.open_for_joining", created_at: "2026-12-01T10:00:00.000Z", actor: "Alex" },
      { action: "event.status.collection_closed", created_at: "2026-12-02T10:00:00.000Z", actor: "Sam" },
      { action: "event.status.preparation_started", created_at: "2026-12-03T10:00:00.000Z", actor: "Alex" },
    ], "2026-12-01T09:00:00.000Z");
    expect(steps.map((step) => step.state)).toEqual(["complete", "complete", "complete", "current", "upcoming", "upcoming"]);
    expect(steps[2]).toMatchObject({ at: "2026-12-02T10:00:00.000Z", actor: "Sam" });
  });

  it("shows cancellation as paused and completed events as finished", () => {
    const cancelled = eventLifecycle("cancelled", [], "2026-12-01T09:00:00.000Z");
    expect(cancelled[0].state).toBe("complete");
    expect(cancelled.slice(1).every((step) => step.state === "paused")).toBe(true);
    expect(eventLifecycle("completed", [], "2026-12-01T09:00:00.000Z").every((step) => step.state === "complete")).toBe(true);
  });
});
