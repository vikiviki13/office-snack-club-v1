import Link from "next/link";
import { Bell, LogOut, Search } from "lucide-react";
import { logoutAction } from "@/features/authentication/actions";
import { switchOrganizationAction } from "@/features/organizations/actions";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { InstallApp } from "@/components/shared/pwa";
import { Breadcrumbs } from "@/components/shared/breadcrumbs";
import { Logo, DemoBadgeInline } from "./logo-bits";
import { BottomNav, SidebarNav, type NavItem } from "./nav";
import type { Membership, Profile } from "@/types";
import { isManager } from "@/lib/permissions";

export function buildNav(role: Membership["role"], superAdmin: boolean): NavItem[] {
  const mgr = isManager(role, superAdmin);
  const items: NavItem[] = [
    { href: "/dashboard", label: "Home", icon: "dashboard", mobile: true },
    { href: "/events", label: "Events", icon: "events", mobile: true },
    ...(mgr
      ? ([
          { href: "/payments", label: "Payments", icon: "payments" },
          { href: "/expenses", label: "Expenses", icon: "expenses" },
          { href: "/inventory", label: "Inventory", icon: "inventory" },
          { href: "/members", label: "Members", icon: "members", mobile: true },
          { href: "/reports", label: "Reports", icon: "reports" },
        ] as NavItem[])
      : ([{ href: "/payments", label: "My payments", icon: "payments", mobile: true }] as NavItem[])),
    { href: "/notifications", label: "Alerts", icon: "notifications", mobile: true },
    ...(mgr ? ([{ href: "/settings", label: "Settings", icon: "settings" }] as NavItem[]) : []),
    { href: "/profile", label: "Profile", icon: "profile", mobile: true },
    ...(superAdmin ? ([{ href: "/admin", label: "Platform", icon: "admin" }] as NavItem[]) : []),
  ];
  return items;
}

export function AppShell({
  profile,
  memberships,
  active,
  unread,
  children,
}: {
  profile: Profile;
  memberships: Membership[];
  active: Membership;
  unread: number;
  children: React.ReactNode;
}) {
  const nav = buildNav(active.role, profile.is_super_admin);
  const initials = (profile.full_name || profile.email).split(/\s+/).map((s) => s[0]).slice(0, 2).join("").toUpperCase();

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[250px_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 border-r border-border bg-surface p-4 md:flex">
        <Link href="/dashboard" aria-label="Office Snack Club home" className="px-2 pt-1">
          <Logo />
        </Link>
        <SidebarNav items={nav} unread={unread} />
        <div className="mt-auto rounded-xl border border-border bg-muted/50 p-3 text-xs text-muted-foreground">
          <p className="truncate font-semibold text-foreground">{active.organizations.name}</p>
          <p className="capitalize">{active.role}</p>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="pt-safe sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur">
          <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4">
            <Link href="/dashboard" className="md:hidden" aria-label="Office Snack Club home">
              <Logo className="text-base" />
            </Link>

            <div className="hidden min-w-0 flex-1 items-center gap-4 md:flex">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-sm font-semibold">{active.organizations.name}</span>
                {active.organizations.is_demo ? <DemoBadgeInline /> : null}
              </div>
              <form action="/events" method="get" role="search" className="relative ml-auto max-w-xs flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <input
                  name="q"
                  type="search"
                  placeholder="Search events…"
                  aria-label="Quick search events"
                  className="h-9 w-full rounded-xl border border-border bg-surface pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
              </form>
            </div>

            <div className="flex items-center gap-1">
              <Link
                href="/notifications"
                aria-label={unread > 0 ? `Notifications (${unread} unread)` : "Notifications"}
                className="relative inline-flex size-10 items-center justify-center rounded-xl text-foreground hover:bg-muted"
              >
                <Bell className="size-4" aria-hidden />
                {unread > 0 ? (
                  <span className="absolute right-2 top-2 size-2 rounded-full bg-danger" />
                ) : null}
              </Link>
              <InstallApp variant="ghost" />
              <ThemeToggle />
              <details className="group relative">
                <summary
                  aria-label="Account menu"
                  className="flex size-10 cursor-pointer list-none items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground [&::-webkit-details-marker]:hidden"
                >
                  {initials || "U"}
                </summary>
                <div className="absolute right-0 top-12 z-50 w-64 rounded-2xl border border-border bg-surface p-2 shadow-elevated">
                  <div className="px-3 py-2">
                    <p className="truncate text-sm font-bold">{profile.full_name || "Account"}</p>
                    <p className="truncate text-xs text-muted-foreground">{profile.email}</p>
                  </div>
                  {memberships.length > 1 ? (
                    <div className="border-t border-border py-1">
                      <p className="px-3 py-1 text-xs font-semibold text-muted-foreground">Switch organization</p>
                      {memberships.map((m) => (
                        <form key={m.org_id} action={switchOrganizationAction}>
                          <input type="hidden" name="org_id" value={m.org_id} />
                          <button className="flex min-h-9 w-full items-center justify-between rounded-lg px-3 text-left text-sm hover:bg-muted">
                            <span className="truncate">{m.organizations.name}</span>
                            {m.org_id === active.org_id ? <span className="text-xs text-primary">Current</span> : null}
                          </button>
                        </form>
                      ))}
                    </div>
                  ) : null}
                  <div className="border-t border-border pt-1">
                    <Link href="/profile" className="flex min-h-9 items-center rounded-lg px-3 text-sm hover:bg-muted">
                      Profile
                    </Link>
                    <form action={logoutAction}>
                      <button className="flex min-h-9 w-full items-center gap-2 rounded-lg px-3 text-sm text-danger hover:bg-muted">
                        <LogOut className="size-4" aria-hidden /> Sign out
                      </button>
                    </form>
                  </div>
                </div>
              </details>
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-28 md:pb-10">
          <Breadcrumbs />
          {children}
        </main>
      </div>
      <BottomNav items={nav} unread={unread} />
    </div>
  );
}
