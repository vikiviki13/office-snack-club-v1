import { canApproveWithHierarchy } from "@/lib/permissions";
import type { ApprovalHierarchyConfig, EventStatus, OrgRole, PrepStage, SnackEvent } from "@/types";

export const EVENT_LIFECYCLE_ORDER: EventStatus[] = [
  "draft",
  "pending_approval",
  "approved",
  "published",
  "open_for_joining",
  "collection_closing",
  "collection_closed",
  "payment_reconciliation",
  "food_planning",
  "preparation_started",
  "snacks_ready",
  "distribution_completed",
  "financial_reconciliation",
  "completed",
  "closed",
];

/**
 * Explicit state transition table.
 * Preserves full compatibility with existing statuses (`published`, `open_for_joining`, `collection_closing`,
 * `collection_closed`, `preparation_started`, `snacks_ready`, `completed`, `cancelled`) while supporting the
 * extended lifecycle stages (`pending_approval`, `approved`, `payment_reconciliation`, `food_planning`,
 * `distribution_completed`, `financial_reconciliation`, `closed`).
 */
export const ALLOWED_TRANSITIONS: Record<EventStatus, EventStatus[]> = {
  draft: ["pending_approval", "published", "open_for_joining", "cancelled"],
  pending_approval: ["approved", "draft", "cancelled"],
  approved: ["published", "open_for_joining", "draft", "cancelled"],
  published: ["open_for_joining", "draft", "cancelled"],
  open_for_joining: ["collection_closing", "collection_closed", "cancelled"],
  collection_closing: ["open_for_joining", "collection_closed", "cancelled"],
  collection_closed: ["open_for_joining", "payment_reconciliation", "food_planning", "preparation_started", "cancelled"],
  payment_reconciliation: ["food_planning", "preparation_started", "collection_closed", "cancelled"],
  food_planning: ["preparation_started", "payment_reconciliation", "cancelled"],
  preparation_started: ["snacks_ready", "cancelled"],
  snacks_ready: ["distribution_completed", "completed", "cancelled"],
  distribution_completed: ["financial_reconciliation", "completed", "closed"],
  financial_reconciliation: ["closed", "completed"],
  completed: ["financial_reconciliation", "closed"],
  closed: [],
  cancelled: ["draft"],
};

export const STATUS_META: Record<EventStatus, { label: string; tone: "neutral" | "success" | "warning" | "danger" | "brand" }> = {
  draft: { label: "Draft", tone: "neutral" },
  pending_approval: { label: "Pending approval", tone: "warning" },
  approved: { label: "Approved", tone: "brand" },
  published: { label: "Published", tone: "brand" },
  open_for_joining: { label: "Open for joining", tone: "success" },
  collection_closing: { label: "Collection closing", tone: "warning" },
  collection_closed: { label: "Registration closed", tone: "neutral" },
  payment_reconciliation: { label: "Payment reconciliation", tone: "warning" },
  food_planning: { label: "Food planning", tone: "brand" },
  preparation_started: { label: "Preparation", tone: "warning" },
  snacks_ready: { label: "Ready for distribution", tone: "success" },
  distribution_completed: { label: "Distribution completed", tone: "brand" },
  financial_reconciliation: { label: "Financial reconciliation", tone: "warning" },
  completed: { label: "Completed", tone: "neutral" },
  closed: { label: "Closed", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "danger" },
};

export function isRegistrationOpenStatus(status: EventStatus): boolean {
  return status === "open_for_joining" || status === "collection_closing";
}

export function isPreparationUnlockedStatus(status: EventStatus): boolean {
  return [
    "collection_closed",
    "payment_reconciliation",
    "food_planning",
    "preparation_started",
    "snacks_ready",
  ].includes(status);
}

export function isArchivedOrTerminal(status: EventStatus): boolean {
  return status === "completed" || status === "closed" || status === "cancelled";
}

export function defaultPrepStage(status: EventStatus, current: PrepStage): PrepStage {
  if (["draft", "pending_approval", "approved", "published", "open_for_joining", "collection_closing"].includes(status)) {
    return "awaiting_collection_closure";
  }
  if (["collection_closed", "payment_reconciliation", "food_planning"].includes(status)) {
    return current === "ingredients_purchased" ? current : "ready_to_prepare";
  }
  if (status === "preparation_started") {
    return ["awaiting_collection_closure", "ready_to_prepare", "ingredients_purchased"].includes(current)
      ? "preparation_started"
      : current;
  }
  if (status === "snacks_ready") return "snacks_ready";
  if (["distribution_completed", "financial_reconciliation", "completed", "closed"].includes(status)) {
    return "distribution_completed";
  }
  return current;
}

export function validateTransition(
  event: Pick<SnackEvent, "status" | "requires_approval">,
  to: EventStatus,
  actorRole: OrgRole | "super",
  reason?: string | null,
  approvalHierarchy?: ApprovalHierarchyConfig,
): { ok: true } | { ok: false; error: string } {
  if (actorRole === "participant") {
    return { ok: false, error: "Not allowed" };
  }

  const allowed = ALLOWED_TRANSITIONS[event.status] ?? [];
  if (!allowed.includes(to)) {
    return {
      ok: false,
      error: `Cannot move an event from ${event.status.replaceAll("_", " ")} to ${to.replaceAll("_", " ")}`,
    };
  }

  // Enforce approval workflow when required
  if (event.requires_approval) {
    if (event.status === "draft" && (to === "published" || to === "open_for_joining")) {
      return { ok: false, error: "This event requires approval before publishing. Submit for approval first." };
    }
  }

  // Configurable approval hierarchy for pending approvals
  if (event.status === "pending_approval" && to === "approved" && !canApproveWithHierarchy(actorRole, "event_approval_roles", approvalHierarchy)) {
    return { ok: false, error: "Only authorized approvers can approve events" };
  }

  // Require a reason when cancelling an active/published event (optional for drafts)
  if (to === "cancelled" && event.status !== "draft" && reason !== undefined && reason !== null && reason.trim().length > 0 && reason.trim().length < 3) {
    return { ok: false, error: "Provide a brief cancellation reason (at least 3 characters)" };
  }

  return { ok: true };
}

export interface TransitionOption {
  to: EventStatus;
  label: string;
  variant?: "default" | "outline";
}

export function getAvailableTransitions(
  event: Pick<SnackEvent, "status" | "requires_approval">,
  actorRole: OrgRole | "super",
  approvalHierarchy?: ApprovalHierarchyConfig,
): TransitionOption[] {
  if (actorRole === "participant") return [];
  const canApprove = canApproveWithHierarchy(actorRole, "event_approval_roles", approvalHierarchy);

  switch (event.status) {
    case "draft":
      if (event.requires_approval) {
        return [{ to: "pending_approval", label: "Submit for approval" }];
      }
      return [
        { to: "open_for_joining", label: "Publish and open joining" },
        { to: "published", label: "Publish only", variant: "outline" },
      ];
    case "pending_approval":
      return canApprove
        ? [
            { to: "approved", label: "Approve event" },
            { to: "draft", label: "Return to draft", variant: "outline" },
          ]
        : [{ to: "draft", label: "Withdraw to draft", variant: "outline" }];
    case "approved":
      return [
        { to: "open_for_joining", label: "Publish and open joining" },
        { to: "published", label: "Publish only", variant: "outline" },
      ];
    case "published":
      return [
        { to: "open_for_joining", label: "Open for joining" },
        { to: "draft", label: "Back to draft", variant: "outline" },
      ];
    case "open_for_joining":
      return [
        { to: "collection_closed", label: "Close registration" },
        { to: "collection_closing", label: "Mark as closing soon", variant: "outline" },
      ];
    case "collection_closing":
      return [
        { to: "collection_closed", label: "Close registration" },
        { to: "open_for_joining", label: "Keep open", variant: "outline" },
      ];
    case "collection_closed":
      return [
        { to: "preparation_started", label: "Start preparation" },
        { to: "payment_reconciliation", label: "Payment reconciliation", variant: "outline" },
        { to: "food_planning", label: "Food planning", variant: "outline" },
        { to: "open_for_joining", label: "Reopen joining", variant: "outline" },
      ];
    case "payment_reconciliation":
      return [
        { to: "food_planning", label: "Move to food planning" },
        { to: "preparation_started", label: "Start preparation", variant: "outline" },
      ];
    case "food_planning":
      return [{ to: "preparation_started", label: "Start preparation" }];
    case "preparation_started":
      return [{ to: "snacks_ready", label: "Snacks are ready" }];
    case "snacks_ready":
      return [
        { to: "distribution_completed", label: "Complete distribution" },
        { to: "completed", label: "Mark completed", variant: "outline" },
      ];
    case "distribution_completed":
      return [
        { to: "financial_reconciliation", label: "Financial reconciliation" },
        { to: "closed", label: "Close event", variant: "outline" },
      ];
    case "financial_reconciliation":
      return [{ to: "closed", label: "Close event" }];
    case "completed":
      return [{ to: "closed", label: "Archive & close event", variant: "outline" }];
    case "cancelled":
      return [{ to: "draft", label: "Reopen as draft" }];
    default:
      return [];
  }
}
