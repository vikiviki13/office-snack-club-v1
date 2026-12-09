import { Badge } from "@/components/ui/badge";
import { STATUS_META } from "@/lib/events/lifecycle";
import type { EventStatus, PaymentStatus } from "@/types";

export const EVENT_STATUS = STATUS_META;

export const PAYMENT_STATUS: Record<PaymentStatus, { label: string; tone: "neutral" | "success" | "warning" | "danger" | "brand" }> = {
  pending: { label: "Pending", tone: "warning" },
  awaiting_verification: { label: "Awaiting verification", tone: "brand" },
  paid: { label: "Paid", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  expired: { label: "Expired", tone: "neutral" },
  refunded: { label: "Refunded", tone: "neutral" },
  rejected: { label: "Rejected", tone: "danger" },
};

export function EventStatusBadge({ status }: { status: EventStatus }) {
  const s = EVENT_STATUS[status] ?? { label: status.replaceAll("_", " "), tone: "neutral" as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const s = PAYMENT_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function DemoBadge() {
  return <Badge tone="warning" title="Sample data for demonstration. Not a real transaction.">Demo data</Badge>;
}
