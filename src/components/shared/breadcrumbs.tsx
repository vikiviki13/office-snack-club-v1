"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";

const LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  events: "Events",
  new: "New event",
  calendar: "Calendar",
  edit: "Edit",
  participants: "Participants",
  payments: "Payments",
  "food-planning": "Food Planning",
  preparation: "Preparation",
  expenses: "Expenses",
  distribution: "Distribution",
  settlement: "Settlement",
  reports: "Reports",
  activity: "Activity",
  inventory: "Inventory & Recipes",
  members: "Members",
  notifications: "Notifications",
  settings: "Settings",
  profile: "Profile",
  admin: "Platform",
  pay: "Payment",
};

export function Breadcrumbs() {
  const pathname = usePathname();
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length <= 1) return null;

  const crumbs = segments.map((seg, idx) => {
    const href = "/" + segments.slice(0, idx + 1).join("/");
    const label = LABELS[seg] ?? (seg.length > 14 ? "Details" : seg);
    return { href, label, last: idx === segments.length - 1 };
  });

  return (
    <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-1 text-xs font-medium text-muted-foreground">
      <Link href="/dashboard" className="hover:text-foreground">Home</Link>
      {crumbs.map((c) => (
        <span key={c.href} className="flex items-center gap-1">
          <ChevronRight className="size-3.5" aria-hidden />
          {c.last ? (
            <span className="font-semibold text-foreground" aria-current="page">{c.label}</span>
          ) : (
            <Link href={c.href} className="hover:text-foreground">{c.label}</Link>
          )}
        </span>
      ))}
    </nav>
  );
}
