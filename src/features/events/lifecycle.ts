import type { EventStatus } from "@/types";

export interface LifecycleLog { action: string; created_at: string; actor?: string }
export interface LifecycleStep { id: string; label: string; state: "complete" | "current" | "upcoming" | "paused"; at?: string; actor?: string }

export function eventLifecycle(status: EventStatus, logs: LifecycleLog[], createdAt: string): LifecycleStep[] {
  const byAction = new Map(logs.map((log) => [log.action, log]));
  const find = (...actions: string[]) => actions.map((action) => byAction.get(action)).find(Boolean);
  const is = (...states: EventStatus[]) => states.includes(status);
  const step = (id: string, label: string, state: LifecycleStep["state"], log?: LifecycleLog, fallback?: string): LifecycleStep => ({
    id, label, state, ...(log?.created_at || fallback ? { at: log?.created_at ?? fallback } : {}), ...(log?.actor ? { actor: log.actor } : {}),
  });
  const steps = [
    step("created", "Event created", "complete", undefined, createdAt),
    step("participants", "Participant management", is("open_for_joining", "collection_closing") ? "current" : is("draft", "published") ? "upcoming" : "complete",
      find("event.status.open_for_joining", "event.status.collection_closing", "event.status.collection_closed")),
    step("collection", "Payment collection", is("open_for_joining", "collection_closing") ? "current" : is("draft", "published") ? "upcoming" : "complete",
      find("event.status.collection_closed")),
    step("preparation", "Preparation", is("collection_closed", "preparation_started") ? "current" : is("snacks_ready", "completed") ? "complete" : "upcoming",
      find("event.status.preparation_started", "event.prep_stage")),
    step("distribution", "Distribution", is("snacks_ready") ? "current" : is("completed") ? "complete" : "upcoming",
      find("event.status.snacks_ready")),
    step("complete", "Completion", is("completed") ? "complete" : "upcoming", find("event.status.completed")),
  ];
  if (status === "cancelled") {
    const set = (id: string, state: LifecycleStep["state"]) => {
      const target = steps.find((item) => item.id === id);
      if (target) target.state = state;
    };
    set("participants", find("event.status.collection_closed") ? "complete" : "paused");
    set("collection", find("event.status.collection_closed") ? "complete" : "paused");
    set("preparation", find("event.status.snacks_ready") ? "complete" : "paused");
    set("distribution", "paused");
    set("complete", "paused");
  }
  return steps;
}
