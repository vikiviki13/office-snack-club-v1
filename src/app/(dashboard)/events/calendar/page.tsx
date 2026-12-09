import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, List } from "lucide-react";
import { requireOrgContext } from "@/lib/auth";
import { listEvents } from "@/lib/db/queries";
import { PageHeader } from "@/components/shared/common";
import { EventStatusBadge } from "@/components/shared/badges";
import { Card } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { formatTime, todayInTz } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Event calendar" };

export default async function EventCalendarPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month } = await searchParams;
  const { active, isManager } = await requireOrgContext();
  const tz = active.organizations.timezone;
  const today = todayInTz(tz);

  const targetMonth = month && /^\d{4}-\d{2}$/.test(month) ? month : today.slice(0, 7);
  const [year, mon] = targetMonth.split("-").map(Number);
  const firstDay = new Date(Date.UTC(year, mon - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const startWeekday = firstDay.getUTCDay(); // 0=Sun

  const prevDate = new Date(Date.UTC(year, mon - 2, 1));
  const nextDate = new Date(Date.UTC(year, mon, 1));
  const prevMonth = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, "0")}`;
  const nextMonth = `${nextDate.getUTCFullYear()}-${String(nextDate.getUTCMonth() + 1).padStart(2, "0")}`;
  const monthLabel = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(firstDay);

  const events = await listEvents(active.org_id, isManager, "all", today);
  const byDate = new Map<string, typeof events>();
  for (const e of events) {
    if (e.event_date.startsWith(targetMonth)) {
      byDate.set(e.event_date, [...(byDate.get(e.event_date) ?? []), e]);
    }
  }

  const cells: (number | null)[] = [
    ...Array.from({ length: startWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  return (
    <>
      <PageHeader
        title="Event calendar"
        description={monthLabel}
        actions={
          <div className="flex items-center gap-2">
            <Link href={`/events/calendar?month=${prevMonth}`} className={buttonVariants({ variant: "outline", size: "icon" })} aria-label="Previous month">
              <ChevronLeft className="size-4" />
            </Link>
            <Link href={`/events/calendar?month=${nextMonth}`} className={buttonVariants({ variant: "outline", size: "icon" })} aria-label="Next month">
              <ChevronRight className="size-4" />
            </Link>
            <Link href="/events" className={buttonVariants({ variant: "outline" })}>
              <List className="size-4" aria-hidden /> List view
            </Link>
          </div>
        }
      />

      <Card className="overflow-hidden">
        <div className="grid grid-cols-7 border-b border-border bg-muted text-center text-xs font-semibold text-muted-foreground">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
            <div key={d} className="py-2">
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 divide-x divide-y divide-border">
          {cells.map((day, idx) => {
            if (day === null) return <div key={`empty-${idx}`} className="min-h-24 bg-muted/30 p-2" />;
            const dateStr = `${targetMonth}-${String(day).padStart(2, "0")}`;
            const dayEvents = byDate.get(dateStr) ?? [];
            const isToday = dateStr === today;
            return (
              <div key={dateStr} className="min-h-24 p-1.5 sm:p-2">
                <p className={`mb-1 text-xs font-bold ${isToday ? "inline-flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground" : "text-muted-foreground"}`}>
                  {day}
                </p>
                <div className="flex flex-col gap-1">
                  {dayEvents.map((ev) => (
                    <Link key={ev.id} href={`/events/${ev.id}`} className="block rounded-lg border border-border bg-surface p-1.5 text-xs hover:border-primary">
                      <p className="truncate font-semibold">{ev.dish_name}</p>
                      <p className="truncate text-[10px] text-muted-foreground">{formatTime(ev.serving_time, tz)}</p>
                      <div className="mt-1 hidden sm:block">
                        <EventStatusBadge status={ev.status} />
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </>
  );
}
