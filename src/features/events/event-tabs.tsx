"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils/cn";

export function EventTabs({ id }: { id: string }) {
  const pathname = usePathname();
  const tabs = [
    ["", "Overview"],
    ["/participants", "Participants"],
    ["/payments", "Payments"],
    ["/food-planning", "Food Planning"],
    ["/preparation", "Preparation"],
    ["/expenses", "Expenses"],
    ["/distribution", "Distribution"],
    ["/settlement", "Settlement"],
    ["/reports", "Reports"],
    ["/activity", "Activity"],
  ];
  return (
    <nav aria-label="Event sections" className="-mx-4 mb-5 overflow-x-auto px-4">
      <ul className="flex w-max gap-1 border-b border-border">
        {tabs.map(([path, label]) => {
          const href = `/events/${id}${path}`;
          const on = pathname === href;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-semibold whitespace-nowrap",
                  on ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
