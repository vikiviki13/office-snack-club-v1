import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { requireOrgContext } from "@/lib/auth";
import { listEvents } from "@/lib/db/queries";
import { PageHeader, EmptyState } from "@/components/shared/common";
import { EventStatusBadge, DemoBadge } from "@/components/shared/badges";
import { Card } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { formatDate, formatMoney, formatTime } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";

export const metadata: Metadata = { title: "Snack events" };

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view = "upcoming" } = await searchParams;
  const { active, isManager } = await requireOrgContext();
  const today = new Date().toISOString().slice(0, 10);
  const events = await listEvents(active.org_id, isManager, (["upcoming", "past", "all"].includes(view) ? view : "upcoming") as "upcoming" | "past" | "all", today);
  const tz = active.organizations.timezone;

  return (
    <>
      <PageHeader title="Snack events" description="Upcoming and past snack events in your office."
        actions={isManager ? <Link href="/events/new" className={buttonVariants()}><Plus /> New event</Link> : null} />
      <div role="tablist" aria-label="Filter events" className="mb-4 flex gap-1 rounded-xl bg-muted p-1 text-sm font-semibold sm:w-fit">
        {["upcoming", "past", "all"].map((v) => (
          <Link key={v} href={`/events?view=${v}`} role="tab" aria-selected={view === v} className={cn("flex-1 rounded-lg px-4 py-1.5 text-center capitalize sm:flex-none", view === v ? "bg-surface shadow-card" : "text-muted-foreground")}>{v}</Link>
        ))}
      </div>
      {events.length === 0 ? (
        <EmptyState title="No events here yet" body={isManager ? "Create the first snack event and share the link with your colleagues." : "When an organizer publishes an event, it will show up here."} href={isManager ? "/events/new" : undefined} cta="Create event" />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {events.map((e) => (
            <li key={e.id}>
              <Link href={`/events/${e.id}`} className="block">
                <Card className="p-4 transition-colors hover:border-primary">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0"><h2 className="truncate text-lg font-bold">{e.dish_name}</h2><p className="truncate text-sm text-muted-foreground">{e.title}</p></div>
                    <EventStatusBadge status={e.status} />
                  </div>
                  <p className="mt-3 text-sm">{formatDate(e.event_date, tz)} · serving {formatTime(e.serving_time, tz)}</p>
                  <div className="mt-2 flex items-center justify-between text-sm text-muted-foreground">
                    <span>{e.location}</span>
                    <span className="flex items-center gap-2"><span className="font-semibold text-foreground">{formatMoney(e.contribution_amount, e.currency)}</span>{e.is_demo ? <DemoBadge /> : null}</span>
                  </div>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
