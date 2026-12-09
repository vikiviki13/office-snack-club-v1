import { Badge } from "@/components/ui/badge";
import type { EventStatus, PaymentStatus } from "@/types";

export const EVENT_STATUS: Record<EventStatus, { label: string; tone: "neutral" | "success" | "warning" | "danger" | "brand" }> = {
  draft: { label: "Draft", tone: "neutral" },
  published: { label: "Published", tone: "brand" },
  open_for_joining: { label: "Open for joining", tone: "success" },
  collection_closing: { label: "Collection closing", tone: "warning" },
  collection_closed: { label: "Collection closed", tone: "neutral" },
  preparation_started: { label: "Preparing", tone: "warning" },
  snacks_ready: { label: "Snacks ready", tone: "success" },
  completed: { label: "Completed", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "danger" },
};

export const PAYMENT_STATUS: Record<PaymentStatus, { label: string; tone: "neutral" | "success" | "warning" | "danger" | "brand" }> = {
  pending: { label: "Pending", tone: "warning" },
  processing: { label: "Processing", tone: "brand" },
  awaiting_verification: { label: "Awaiting verification", tone: "brand" },
  paid: { label: "Paid", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  expired: { label: "Expired", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  refunded: { label: "Refunded", tone: "neutral" },
  rejected: { label: "Rejected", tone: "danger" },
};

export function EventStatusBadge({ status }: { status: EventStatus }) {
  const s = EVENT_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const s = PAYMENT_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
export function DemoBadge() {
  return <Badge tone="warning" title="Sample data for demonstration. Not a real transaction.">Demo data</Badge>;
}
