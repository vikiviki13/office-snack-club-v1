"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, CalendarDays, CreditCard, LayoutDashboard, Package, Receipt, ShieldCheck, Settings, UserRound, Users, BarChart3 } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export interface NavItem { href: string; label: string; icon: keyof typeof ICONS; mobile?: boolean }
const ICONS = { dashboard: LayoutDashboard, events: CalendarDays, payments: CreditCard, expenses: Receipt, members: Users, inventory: Package, reports: BarChart3, notifications: Bell, settings: Settings, profile: UserRound, admin: ShieldCheck };

function active(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}

export function SidebarNav({ items, unread }: { items: NavItem[]; unread: number }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {items.map((i) => {
        const Icon = ICONS[i.icon];
        const on = active(pathname, i.href);
        return (
          <Link key={i.href} href={i.href} aria-current={on ? "page" : undefined}
            className={cn("flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors", on ? "bg-primary-soft text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
            <Icon className="size-[18px]" aria-hidden />
            <span className="flex-1">{i.label}</span>
            {i.icon === "notifications" && unread > 0 ? <span className="rounded-full bg-primary px-1.5 text-[11px] font-bold text-primary-foreground">{unread}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}

export function BottomNav({ items, unread }: { items: NavItem[]; unread: number }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 backdrop-blur md:hidden">
      <ul className="mx-auto flex max-w-lg items-stretch justify-around">
        {items.filter((i) => i.mobile).map((i) => {
          const Icon = ICONS[i.icon];
          const on = active(pathname, i.href);
          return (
            <li key={i.href} className="flex-1">
              <Link href={i.href} aria-current={on ? "page" : undefined} className={cn("relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold", on ? "text-primary" : "text-muted-foreground")}>
                <Icon className="size-5" aria-hidden />
                {i.label}
                {i.icon === "notifications" && unread > 0 ? <span className="absolute right-[28%] top-1.5 size-2 rounded-full bg-danger" aria-label={`${unread} unread`} /> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
