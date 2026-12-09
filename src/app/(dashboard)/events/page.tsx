import type { Metadata } from "next";
import Link from "next/link";
import { Calendar, Plus, Search } from "lucide-react";
import { requireOrgContext } from "@/lib/auth";
import { listWorkspaceEvents, type EventWorkspaceTab } from "@/lib/db/queries";
import { PageHeader, EmptyState } from "@/components/shared/common";
import { EventStatusBadge, DemoBadge } from "@/components/shared/badges";
import { Card } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { formatDate, formatMoney, formatTime, todayInTz } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";

export const metadata: Metadata = { title: "Snack events" };

const TABS: { key: EventWorkspaceTab; label: string; managerOnly?: boolean }[] = [
  { key: "all", label: "All" },
  { key: "upcoming", label: "Upcoming" },
  { key: "active", label: "Active" },
  { key: "draft", label: "Drafts", managerOnly: true },
  { key: "pending_approval", label: "Pending approval", managerOnly: true },
  { key: "completed", label: "Completed" },
  { key: "cancelled", label: "Cancelled" },
  { key: "archived", label: "Archived", managerOnly: true },
];

export default async function EventsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; tab?: string; q?: string; category?: string; sort?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const { active, isManager } = await requireOrgContext();
  const tz = active.organizations.timezone;
  const today = todayInTz(tz);

  // Preserve compatibility with ?view=upcoming|past|all
  let tab = (sp.tab ?? "all") as EventWorkspaceTab;
  if (!sp.tab && sp.view) {
    if (sp.view === "upcoming") tab = "upcoming";
    else if (sp.view === "past") tab = "completed";
    else tab = "all";
  }
  const allowedTabs = TABS.filter((t) => isManager || !t.managerOnly);
  if (!allowedTabs.some((t) => t.key === tab)) tab = "all";

  const q = sp.q ?? "";
  const category = sp.category ?? "all";
  const sort = (["date_desc", "date_asc", "title", "amount_desc"].includes(sp.sort ?? "") ? sp.sort : "date_desc") as
    | "date_desc"
    | "date_asc"
    | "title"
    | "amount_desc";
  const page = Math.max(1, Number(sp.page ?? "1") || 1);

  const result = await listWorkspaceEvents(active.org_id, isManager, {
    tab,
    q,
    category,
    sort,
    page,
    pageSize: 12,
    today,
  });

  const buildUrl = (over: Record<string, string | number>) => {
    const p = new URLSearchParams();
    const merged = { tab, q, category, sort, page: String(page), ...over };
    for (const [k, v] of Object.entries(merged)) {
      if (v !== undefined && v !== "" && !(k === "category" && v === "all") && !(k === "page" && String(v) === "1")) {
        p.set(k, String(v));
      }
    }
    return `/events?${p.toString()}`;
  };

  return (
    <>
      <PageHeader
        title="Snack events"
        description="Plan, manage, and track snack events across your office."
        actions={
          <div className="flex items-center gap-2">
            <Link href="/events/calendar" className={buttonVariants({ variant: "outline" })}>
              <Calendar className="size-4" aria-hidden /> Calendar
            </Link>
            {isManager ? (
              <Link href="/events/new" className={buttonVariants()}>
                <Plus className="size-4" aria-hidden /> New event
              </Link>
            ) : null}
          </div>
        }
      />

      <div role="tablist" aria-label="Event status views" className="-mx-4 mb-4 overflow-x-auto px-4">
        <div className="flex w-max gap-1 rounded-xl bg-muted p-1 text-sm font-semibold">
          {allowedTabs.map((t) => (
            <Link
              key={t.key}
              href={buildUrl({ tab: t.key, page: 1 })}
              role="tab"
              aria-selected={tab === t.key}
              className={cn(
                "rounded-lg px-3.5 py-1.5 whitespace-nowrap",
                tab === t.key ? "bg-surface shadow-card text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </Link>
          ))}
        </div>
      </div>

      <form method="get" className="mb-5 grid gap-2 sm:grid-cols-[1fr_160px_170px_auto]" role="search" aria-label="Filter events">
        <input type="hidden" name="tab" value={tab} />
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input name="q" defaultValue={q} placeholder="Search title, dish, code or venue" className="pl-9" aria-label="Search events" />
        </div>
        <Select name="category" defaultValue={category} aria-label="Category">
          <option value="all">All categories</option>
          <option value="snacks">Snacks</option>
          <option value="breakfast">Breakfast</option>
          <option value="lunch">Lunch</option>
          <option value="dinner">Dinner</option>
          <option value="beverages">Beverages</option>
          <option value="celebration">Celebration</option>
          <option value="other">Other</option>
        </Select>
        <Select name="sort" defaultValue={sort} aria-label="Sort by">
          <option value="date_desc">Newest date</option>
          <option value="date_asc">Earliest date</option>
          <option value="title">Dish name (A–Z)</option>
          <option value="amount_desc">Highest contribution</option>
        </Select>
        <Button type="submit" variant="outline">
          Apply
        </Button>
      </form>

      {result.items.length === 0 ? (
        <EmptyState
          title="No events match"
          body={
            isManager
              ? "Try clearing your filters or create a new snack event with the guided wizard."
              : "When an organizer publishes an event, it will show up here."
          }
          href={isManager ? "/events/new" : undefined}
          cta="Create event"
        />
      ) : (
        <>
          <ul className="grid gap-3 sm:grid-cols-2">
            {result.items.map(({ event: e, joined, paid, collected }) => (
              <li key={e.id}>
                <Card className="flex h-full flex-col justify-between p-4 transition-colors hover:border-primary">
                  <Link href={`/events/${e.id}`} className="block">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {e.code} {e.category ? `· ${e.category}` : ""}
                        </p>
                        <h2 className="truncate text-lg font-bold">{e.dish_name}</h2>
                        <p className="truncate text-sm text-muted-foreground">{e.title}</p>
                      </div>
                      <EventStatusBadge status={e.status} />
                    </div>
                    <p className="mt-3 text-sm">
                      {formatDate(e.event_date, tz)} · serving {formatTime(e.serving_time, tz)}
                    </p>
                    <p className="text-xs text-muted-foreground">{e.location}</p>
                  </Link>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                    <span>
                      <strong className="text-foreground">{joined}</strong>
                      {e.max_participants ? `/${e.max_participants}` : ""} joined ·{" "}
                      <strong className="text-success">{paid}</strong> paid ·{" "}
                      <strong className="text-foreground">{formatMoney(collected, e.currency)}</strong>
                    </span>
                    <div className="flex items-center gap-2">
                      {e.is_free || Number(e.contribution_amount) === 0 ? (
                        <span className="font-semibold text-success">Free</span>
                      ) : (
                        <span className="font-semibold text-foreground">{formatMoney(e.contribution_amount, e.currency)}</span>
                      )}
                      {e.is_demo ? <DemoBadge /> : null}
                      {isManager && e.status === "draft" ? (
                        <Link href={`/events/${e.id}/edit`} className="font-semibold text-primary hover:underline">
                          Edit
                        </Link>
                      ) : null}
                    </div>
                  </div>
                </Card>
              </li>
            ))}
          </ul>

          {result.totalPages > 1 ? (
            <div className="mt-6 flex items-center justify-between text-sm">
              <span className="text-muted-foreground">
                Page {result.page} of {result.totalPages} ({result.total} events)
              </span>
              <div className="flex gap-2">
                {result.page > 1 ? (
                  <Link href={buildUrl({ page: result.page - 1 })} className={buttonVariants({ variant: "outline", size: "sm" })}>
                    Previous
                  </Link>
                ) : null}
                {result.page < result.totalPages ? (
                  <Link href={buildUrl({ page: result.page + 1 })} className={buttonVariants({ variant: "outline", size: "sm" })}>
                    Next
                  </Link>
                ) : null}
              </div>
            </div>
          ) : null}
        </>
      )}
    </>
  );
}
