import type { Metadata } from "next";
import Link from "next/link";
import { requireOrgContext } from "@/lib/auth";
import { PageHeader, Stat, EmptyState } from "@/components/shared/common";
import { EventStatusBadge, PaymentStatusBadge, DemoBadge } from "@/components/shared/badges";
import { BarCard, LineCard } from "@/components/shared/charts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { countMembers, listEvents, listMonthlyExpenses, listMyPayments, listPendingPayments, listPrepTasks, listRecentActivity, listRecentExpenses, listRecentPayments, loadOrgStats } from "@/lib/db/queries";
import { formatDate, formatMoney, formatTime, timeAgo } from "@/lib/utils/format";
import type { SnackEvent } from "@/types";
import type { EventStatus } from "@/types";
import { classifyEventDate } from "@/lib/utils/org-date";
import { sumByCurrency } from "@/lib/stats";
import { CurrencyAmounts } from "@/components/shared/currency-amounts";
import { ArrowRight, ReceiptText } from "lucide-react";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const ctx = await requireOrgContext();
  return ctx.isManager ? <ManagerDashboard /> : <ParticipantDashboard />;
}

async function ManagerDashboard() {
  const { active, profile } = await requireOrgContext();
  const tz = active.organizations.timezone;
  const now = new Date();
  const [stats, memberCount, recent, activity, exps, pendingApprovals, recentExpenses, upcomingEvents, allEvents] = await Promise.all([
    loadOrgStats(active.org_id, 60), countMembers(active.org_id), listRecentPayments(active.org_id, 6), listRecentActivity(active.org_id, 8), listMonthlyExpenses(active.org_id),
    listPendingPayments(active.org_id, 5), listRecentExpenses(active.org_id, 5), listEvents(active.org_id, true, "upcoming", now, tz), listEvents(active.org_id, true, "all", now, tz),
  ]);

  const live = stats.filter((s) => !["cancelled"].includes(s.event.status));
  const todays = live.filter((s) => classifyEventDate(s.event.event_date, now, tz) === "today");
  const outstandingByCurrency = sumByCurrency(live
    .filter((s) => ["open_for_joining", "collection_closing"].includes(s.event.status))
    .map((s) => ({ amount: Math.max(0, s.joined * Number(s.event.contribution_amount) - (s.collectedByCurrency[s.event.currency] ?? 0)), currency: s.event.currency })));
  const needsLifecycleAction = [
    ...allEvents.filter((event) => event.status === "draft").map((event) => ({ event })),
    ...live.filter((s) => ["open_for_joining", "collection_closing", "collection_closed", "preparation_started", "snacks_ready"].includes(s.event.status)),
  ].slice(0, 5);
  const prepProgress = await Promise.all(live.filter((s) => ["collection_closed", "preparation_started", "snacks_ready"].includes(s.event.status)).slice(0, 3).map(async (s) => {
    const tasks = await listPrepTasks(s.event.id);
    return { ...s, tasks, done: tasks.filter((task) => task.is_done).length };
  }));
  const chron = [...live].reverse();
  const shortName = (e: SnackEvent) => `${e.dish_name.slice(0, 10)} ${e.event_date.slice(5)}`;
  const monthlyByCurrency = new Map<string, Map<string, number>>();
  for (const x of exps) {
    const byMonth = monthlyByCurrency.get(x.currency) ?? new Map<string, number>();
    byMonth.set(x.purchase_date.slice(0, 7), (byMonth.get(x.purchase_date.slice(0, 7)) ?? 0) + Number(x.amount));
    monthlyByCurrency.set(x.currency, byMonth);
  }
  const anyDemo = live.some((s) => s.event.is_demo);

  return (
    <>
      <PageHeader title={`Hello, ${profile?.full_name.split(" ")[0] || "there"}`} description="Here’s how snack club is doing." actions={<Link href="/events/new" className={buttonVariants()}>New event</Link>} />
      {anyDemo ? <p className="mb-4 rounded-xl bg-warning-soft px-3 py-2 text-sm font-medium">You’re looking at demo data. Payments marked “Demo data” are samples, not real transactions.</p> : null}

      <section aria-label="Key numbers" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Today’s events" value={todays.length} />
        <Stat label="Upcoming events" value={upcomingEvents.length} />
        <Stat label="Members" value={memberCount} />
        <Stat label="Approvals to review" value={pendingApprovals.count} tone={pendingApprovals.count ? "warning" : "success"} />
        <Stat label="Outstanding · open events" value={<CurrencyAmounts totals={outstandingByCurrency} />} hint="Expected contributions less confirmed payments" />
      </section>

      <section className="mt-6 grid gap-4 lg:grid-cols-2" aria-label="Priority actions">
        <Card>
          <CardHeader><div className="flex items-center justify-between gap-3"><CardTitle>Payment approvals</CardTitle><span className="rounded-full bg-warning-soft px-2.5 py-1 text-xs font-bold">{pendingApprovals.count} to review</span></div></CardHeader>
          <CardContent>
            {pendingApprovals.rows.length === 0 ? <p className="text-sm text-muted-foreground">No payments are waiting for review.</p> : <ul className="divide-y divide-border">
              {pendingApprovals.rows.map((payment) => <li key={payment.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0"><p className="truncate text-sm font-semibold">{payment.payer} · {formatMoney(payment.amount, payment.currency)}</p><p className="truncate text-xs text-muted-foreground">{payment.event?.dish_name ?? "Event"} · submitted {payment.submitted_at ? timeAgo(payment.submitted_at) : "recently"}</p></div>
                <Link href={`/events/${payment.event_id}/payments`} className={buttonVariants({ variant: "outline", size: "sm" })}>Review <ArrowRight /></Link>
              </li>)}
            </ul>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Events needing a next step</CardTitle></CardHeader>
          <CardContent>
            {needsLifecycleAction.length === 0 ? <p className="text-sm text-muted-foreground">No event actions are waiting. Create or schedule the next snack event.</p> : <ul className="divide-y divide-border">
              {needsLifecycleAction.map((item) => {
                const event = item.event;
                const nextAction: Partial<Record<EventStatus, string>> = { draft: "Publish event", open_for_joining: "Review collection", collection_closing: "Close collection", collection_closed: "Start preparation", preparation_started: "Update preparation", snacks_ready: "Complete distribution" };
                const next = nextAction[event.status] ?? "Open event";
                return <li key={event.id}><Link href={`/events/${event.id}`} className="flex min-h-12 items-center justify-between gap-3 py-2 text-sm hover:text-primary">
                  <span className="min-w-0"><span className="block truncate font-semibold">{event.dish_name}</span><span className="text-xs capitalize text-muted-foreground">{event.status.replaceAll("_", " ")}</span></span><span className="shrink-0 font-semibold">{next} <ArrowRight className="inline size-4" aria-hidden /></span>
                </Link></li>;
              })}
            </ul>}
          </CardContent>
        </Card>
      </section>

      <section className="mt-6 grid gap-4 lg:grid-cols-2" aria-label="Upcoming and preparation">
        <Card>
          <CardHeader><div className="flex items-center justify-between gap-3"><CardTitle>Upcoming events</CardTitle><Link href="/events" className="text-sm font-semibold text-primary">All events</Link></div></CardHeader>
          <CardContent>
            {upcomingEvents.length === 0 ? <EmptyState title="Nothing scheduled yet" body="Create an event to start planning the next snack break." href="/events/new" cta="Create event" /> : <ul className="divide-y divide-border">
              {upcomingEvents.slice(0, 4).map((event) => <li key={event.id}><Link href={`/events/${event.id}`} className="flex min-h-14 items-center justify-between gap-3 py-2">
                <span className="min-w-0"><span className="block truncate text-sm font-semibold">{event.dish_name}</span><span className="text-xs text-muted-foreground">{formatDate(event.event_date, tz)} · serving {formatTime(event.serving_time, tz)}</span></span><EventStatusBadge status={event.status} />
              </Link></li>)}
            </ul>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Preparation progress</CardTitle></CardHeader>
          <CardContent>
            {prepProgress.length === 0 ? <p className="text-sm text-muted-foreground">Preparation progress appears after collection closes.</p> : <ul className="space-y-4">
              {prepProgress.map((item) => <li key={item.event.id}>
                <div className="flex items-center justify-between gap-3"><Link href={`/events/${item.event.id}/preparation`} className="truncate text-sm font-semibold hover:text-primary">{item.event.dish_name}</Link><span className="shrink-0 text-xs text-muted-foreground">{item.done}/{item.tasks.length} tasks</span></div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`${item.event.dish_name} preparation`} aria-valuemin={0} aria-valuemax={item.tasks.length || 1} aria-valuenow={item.done}><span className="block h-full rounded-full bg-primary" style={{ width: `${item.tasks.length ? Math.round(item.done / item.tasks.length * 100) : 0}%` }} /></div>
                <p className="mt-1 text-xs capitalize text-muted-foreground">{item.event.prep_stage.replaceAll("_", " ")}</p>
              </li>)}
            </ul>}
          </CardContent>
        </Card>
      </section>

      {todays.length ? (
        <section className="mt-6" aria-label="Today">
          <h2 className="mb-2 text-lg font-bold">Today</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {todays.map((s) => (
              <Link key={s.event.id} href={`/events/${s.event.id}`}><Card className="p-4 hover:border-primary">
                <div className="flex items-start justify-between gap-2"><p className="text-lg font-bold">{s.event.dish_name}</p><EventStatusBadge status={s.event.status} /></div>
                <p className="text-sm text-muted-foreground">Serving {formatTime(s.event.serving_time, tz)} · {s.event.location}</p>
                <p className="mt-2 text-sm"><strong>{s.joined}</strong> joined · <strong className="text-success">{s.paid}</strong> paid · {formatMoney(s.collected, s.event.currency)}</p>
              </Card></Link>
            ))}
          </div>
        </section>
      ) : null}

      <section aria-label="Charts" className="mt-6 grid gap-4 md:grid-cols-2">
        <BarCard title="Participation by event" data={chron.map((s) => ({ name: shortName(s.event), value: s.joined }))} />
        {[...new Set(chron.flatMap((s) => Object.keys(s.collectedByCurrency)))].sort().map((currency) => (
          <BarCard key={`collection-${currency}`} title={`Collection by event · ${currency}`} currency={currency} data={chron.filter((s) => s.collectedByCurrency[currency] !== undefined).map((s) => ({ name: shortName(s.event), value: s.collectedByCurrency[currency] }))} />
        ))}
        {monthlyByCurrency.size === 0 ? <BarCard title="Monthly snack expenses" data={[]} empty="Record expenses to see this chart" /> : null}
        {[...monthlyByCurrency.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, monthly]) => (
          <BarCard key={`expenses-${currency}`} title={`Monthly snack expenses · ${currency}`} currency={currency} data={[...monthly.entries()].sort().slice(-6).map(([name, value]) => ({ name, value: Math.round(value) }))} empty="Record expenses to see this chart" />
        ))}
        <LineCard title="Payment success rate by event" suffix="%" data={chron.map((s) => ({ name: shortName(s.event), value: s.rate }))} />
      </section>

      <section className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader><CardTitle>Recent transactions</CardTitle></CardHeader>
          <CardContent>
            {recent.length === 0 ? <p className="text-sm text-muted-foreground">No payments yet.</p> : (
              <ul className="divide-y divide-border">
                {recent.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0"><p className="truncate font-semibold">{p.payer}</p><p className="truncate text-xs text-muted-foreground">{p.dish} · {timeAgo(p.created_at)}</p></div>
                    <div className="flex items-center gap-2">{p.is_demo ? <DemoBadge /> : null}<span className="font-semibold">{formatMoney(p.amount, p.currency)}</span><PaymentStatusBadge status={p.status} /></div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><div className="flex items-center gap-2"><ReceiptText className="size-4 text-primary" aria-hidden /><CardTitle>Recent expenses</CardTitle></div></CardHeader>
          <CardContent>
            {recentExpenses.length === 0 ? <p className="text-sm text-muted-foreground">No expenses recorded yet.</p> : <ul className="divide-y divide-border">
              {recentExpenses.map((expense) => <li key={expense.id} className="flex items-start justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0"><p className="truncate text-sm font-semibold">{expense.description}</p><p className="truncate text-xs text-muted-foreground">{expense.eventTitle} · {expense.payerName}</p></div><span className="shrink-0 text-sm font-semibold">{formatMoney(expense.amount, expense.currency)}</span>
              </li>)}
            </ul>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Recent activity</CardTitle></CardHeader>
          <CardContent>
            {activity.length === 0 ? <p className="text-sm text-muted-foreground">Nothing yet.</p> : (
              <ul className="space-y-2 text-sm">
                {activity.map((a, i) => (
                  <li key={i} className="flex justify-between gap-3"><span className="min-w-0 truncate">{a.actor ? `${a.actor}: ` : ""}{a.action.replace(/^event\.status\./, "event → ").replaceAll(".", " ").replaceAll("_", " ")}</span><span className="shrink-0 text-muted-foreground">{timeAgo(a.created_at)}</span></li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      <section className="mt-6">
        <h2 className="mb-2 text-lg font-bold">Event performance</h2>
        {live.length === 0 ? <EmptyState title="No events yet" body="Create your first snack event to see performance here." href="/events/new" cta="Create event" /> : (
          <Card className="divide-y divide-border">
            {live.slice(0, 6).map((s) => (
              <Link key={s.event.id} href={`/events/${s.event.id}`} className="flex items-center justify-between gap-3 p-3 text-sm hover:bg-muted">
                <span className="min-w-0 truncate font-semibold">{s.event.dish_name} <span className="font-normal text-muted-foreground">· {formatDate(s.event.event_date, tz)}</span></span>
                <span className="shrink-0 text-muted-foreground">{s.paid}/{s.joined} paid · {s.rate}%</span>
              </Link>
            ))}
          </Card>
        )}
      </section>
    </>
  );
}

async function ParticipantDashboard() {
  const { user, active, profile } = await requireOrgContext();
  const tz = active.organizations.timezone;
  const [all, mine] = await Promise.all([listEvents(active.org_id, false, "all", new Date(), tz), listMyPayments(user.id, active.org_id)]);
  const list = all.filter((e) => ["open_for_joining", "collection_closing", "collection_closed", "preparation_started", "snacks_ready"].includes(e.status)).sort((a, b) => a.event_date.localeCompare(b.event_date)).slice(0, 6);
  const payByEvent = new Map(mine.map((p) => [p.event_id, p]));
  return (
    <>
      <PageHeader title={`Hello, ${profile.full_name.split(" ")[0] || "there"}`} description="What’s cooking at the office." />
      {list.length === 0 ? <EmptyState title="No snack events right now" body="When an organizer opens one, it will appear here and in your notifications." /> : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {list.map((e) => {
            const p = payByEvent.get(e.id);
            return (
              <li key={e.id}><Link href={`/events/${e.id}`}><Card className="p-4 hover:border-primary">
                <div className="flex items-start justify-between gap-2"><p className="text-xl font-bold">{e.dish_name}</p><EventStatusBadge status={e.status} /></div>
                <p className="text-sm text-muted-foreground">{formatDate(e.event_date, tz)} · serving {formatTime(e.serving_time, tz)} · {e.location}</p>
                <div className="mt-3 flex items-center justify-between"><span className="font-heading text-xl font-extrabold">{formatMoney(e.contribution_amount, e.currency)}</span>{p ? <PaymentStatusBadge status={p.status} /> : <span className="text-sm font-semibold text-primary">View and join</span>}</div>
              </Card></Link></li>
            );
          })}
        </ul>
      )}
    </>
  );
}
