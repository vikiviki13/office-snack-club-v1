import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, Clock, Package } from "lucide-react";
import { requireOrgContext } from "@/lib/auth";
import { PageHeader, Stat, EmptyState } from "@/components/shared/common";
import { EventStatusBadge, PaymentStatusBadge, DemoBadge } from "@/components/shared/badges";
import { BarCard, LineCard } from "@/components/shared/charts";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { buttonVariants } from "@/components/ui/button";
import {
  listEvents,
  listIngredients,
  listMonthlyExpenses,
  listMyPayments,
  listOrgExpenses,
  listRecentActivity,
  listRecentPayments,
  loadOrgStats,
} from "@/lib/db/queries";
import { C, listWhere } from "@/lib/db/core";
import { summarizeExpenseBudget } from "@/lib/stats";
import { formatDate, formatMoney, formatTime, timeAgo, todayInTz } from "@/lib/utils/format";
import type { PrepTask, SnackEvent } from "@/types";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const ctx = await requireOrgContext();
  return ctx.isManager ? <ManagerDashboard /> : <ParticipantDashboard />;
}

async function ManagerDashboard() {
  const { active, profile } = await requireOrgContext();
  const tz = active.organizations.timezone;
  const today = todayInTz(tz);

  const [stats, allEvents, recent, activity, exps, orgExpenses, ingredients, allTasks] = await Promise.all([
    loadOrgStats(active.org_id, 12),
    listEvents(active.org_id, true, "all", today),
    listRecentPayments(active.org_id, 6),
    listRecentActivity(active.org_id, 8),
    listMonthlyExpenses(active.org_id),
    listOrgExpenses(active.org_id),
    listIngredients(active.org_id),
    listWhere<PrepTask & { org_id?: string }>(C.prepTasks, ["org_id", active.org_id]),
  ]);

  const live = stats.filter((s) => s.event.status !== "cancelled");
  const upcoming = allEvents.filter((e) => e.event_date >= today && !["cancelled", "completed", "closed"].includes(e.status));
  const awaitingApproval = allEvents.filter((e) => e.status === "pending_approval");
  const pendingVerificationEvents = stats.filter((s) => s.awaiting > 0);
  const upcomingDeadlines = upcoming.filter((e) => {
    const ms = new Date(e.collection_deadline).getTime() - Date.now();
    return e.status === "open_for_joining" && ms > 0 && ms <= 48 * 3600_000;
  });

  const totalParticipants = live.reduce((s, r) => s + r.joined, 0);
  const pendingPayments = live.reduce((s, r) => s + Math.max(0, r.joined - r.paid), 0);
  const currencies = [...new Set(live.map((s) => s.event.currency))];
  const primaryCurrency = currencies.length === 1 ? currencies[0] : "INR";
  const verifiedCollection = live.filter((s) => s.event.currency === primaryCurrency).reduce((s, r) => s + r.collected, 0);
  const totalEstBudget = allEvents.reduce((s, e) => s + Number(e.estimated_budget ?? 0), 0);
  const budgetSummary = summarizeExpenseBudget(totalEstBudget, orgExpenses);

  const pendingTasks = allTasks.filter((t) => !t.is_done && t.status !== "completed");
  const overdueTasks = pendingTasks.filter((t) => t.due_date && t.due_date < today);
  const lowIngredients = ingredients.filter((i) => i.available_qty <= i.min_stock_level);
  const attentionCount = awaitingApproval.length + pendingVerificationEvents.length + overdueTasks.length + lowIngredients.length;

  const chron = [...live].reverse();
  const shortName = (e: SnackEvent) => `${e.dish_name.slice(0, 10)} ${e.event_date.slice(5)}`;
  const monthly = new Map<string, number>();
  for (const x of exps) monthly.set(x.purchase_date.slice(0, 7), (monthly.get(x.purchase_date.slice(0, 7)) ?? 0) + Number(x.amount));
  const monthData = [...monthly.entries()].sort().slice(-6).map(([k, v]) => ({ name: k, value: Math.round(v) }));
  const anyDemo = live.some((s) => s.event.is_demo);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Hello, ${profile?.full_name.split(" ")[0] || "there"}`}
        description="Operational & financial overview for your snack club."
        actions={<Link href="/events/new" className={buttonVariants()}>New event</Link>}
      />
      {anyDemo ? (
        <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm font-medium">
          You’re looking at demo data. Payments marked “Demo data” are samples, not real transactions.
        </p>
      ) : null}

      <section aria-label="Key metrics" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total events" value={allEvents.length} />
        <Stat label="Upcoming events" value={upcoming.length} />
        <Stat label="Active participants" value={totalParticipants} />
        <Stat label="Pending payments" value={pendingPayments} tone={pendingPayments ? "warning" : undefined} />
        <Stat
          label="Verified collections"
          value={formatMoney(verifiedCollection, primaryCurrency)}
          tone="success"
          hint={currencies.length > 1 ? `${primaryCurrency} only; see Reports` : "Verified payments only"}
        />
        <Stat label="Total event expenses" value={formatMoney(budgetSummary.approvedExpenses, primaryCurrency)} hint={`${budgetSummary.budgetUtilizationPct}% budget utilized`} />
        <Stat label="Pending tasks" value={pendingTasks.length} hint={overdueTasks.length ? `${overdueTasks.length} overdue` : undefined} tone={overdueTasks.length ? "danger" : undefined} />
        <Stat label="Requiring attention" value={attentionCount} tone={attentionCount ? "warning" : "success"} hint="Approvals, verifications, shortages" />
      </section>

      <section aria-label="Operational queues" className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Pending payment verification</CardTitle>
            <Link href="/payments" className="text-xs font-semibold text-primary hover:underline">Open dashboard</Link>
          </CardHeader>
          <CardContent>
            {pendingVerificationEvents.length === 0 ? (
              <p className="text-sm text-muted-foreground">All submitted payments are verified.</p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {pendingVerificationEvents.map((s) => (
                  <li key={s.event.id} className="flex items-center justify-between gap-2 py-2.5">
                    <Link href={`/events/${s.event.id}/payments`} className="font-semibold hover:text-primary">{s.event.dish_name}</Link>
                    <Badge tone="warning">{s.awaiting} awaiting</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Events awaiting approval & deadlines</CardTitle>
            <Link href="/events?tab=pending_approval" className="text-xs font-semibold text-primary hover:underline">View queue</Link>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {awaitingApproval.length === 0 && upcomingDeadlines.length === 0 ? (
              <p className="text-muted-foreground">No pending approvals or imminent deadlines.</p>
            ) : (
              <>
                {awaitingApproval.map((e) => (
                  <Link key={e.id} href={`/events/${e.id}`} className="flex items-center justify-between gap-2 rounded-xl border border-border p-2.5 hover:border-primary">
                    <span className="font-semibold">{e.dish_name}</span>
                    <Badge tone="warning">Needs approval</Badge>
                  </Link>
                ))}
                {upcomingDeadlines.map((e) => (
                  <Link key={e.id} href={`/events/${e.id}`} className="flex items-center justify-between gap-2 rounded-xl border border-border p-2.5 hover:border-primary">
                    <span className="flex items-center gap-1.5 font-semibold"><Clock className="size-3.5 text-warning" /> {e.dish_name}</span>
                    <span className="text-xs text-muted-foreground">Closes {formatTime(e.collection_deadline, tz)}</span>
                  </Link>
                ))}
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Ingredient shortages & overdue tasks</CardTitle>
            <Link href="/inventory" className="text-xs font-semibold text-primary hover:underline">Inventory</Link>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {lowIngredients.length === 0 && overdueTasks.length === 0 ? (
              <p className="text-muted-foreground">Inventory levels and prep tasks are on track.</p>
            ) : (
              <>
                {lowIngredients.slice(0, 4).map((ing) => (
                  <div key={ing.id} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium"><Package className="size-3.5 text-warning" /> {ing.name}</span>
                    <Badge tone="danger">{ing.available_qty} {ing.unit} left</Badge>
                  </div>
                ))}
                {overdueTasks.slice(0, 4).map((t) => (
                  <Link key={t.id} href={`/events/${t.event_id}/preparation`} className="flex items-center justify-between gap-2 text-danger hover:underline">
                    <span className="flex items-center gap-1.5"><AlertTriangle className="size-3.5" /> {t.title}</span>
                    <span className="text-xs">Due {t.due_date}</span>
                  </Link>
                ))}
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Upcoming events</CardTitle></CardHeader>
          <CardContent>
            {upcoming.length === 0 ? (
              <p className="text-sm text-muted-foreground">No upcoming events scheduled.</p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {upcoming.slice(0, 4).map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-2 py-2.5">
                    <Link href={`/events/${e.id}`} className="min-w-0 truncate font-semibold hover:text-primary">
                      {e.dish_name} <span className="font-normal text-muted-foreground">· {formatDate(e.event_date, tz)}</span>
                    </Link>
                    <EventStatusBadge status={e.status} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      <section aria-label="Financial trends" className="grid gap-4 md:grid-cols-2">
        <BarCard title="Collection trends by event" prefix={primaryCurrency === "INR" ? "₹" : `${primaryCurrency} `} data={chron.map((s) => ({ name: shortName(s.event), value: s.collected }))} />
        <BarCard title="Monthly expense trends" prefix={primaryCurrency === "INR" ? "₹" : `${primaryCurrency} `} data={monthData} empty="Record expenses to see this chart" />
        <BarCard title="Participation by event" data={chron.map((s) => ({ name: shortName(s.event), value: s.joined }))} />
        <LineCard title="Payment success rate" suffix="%" data={chron.map((s) => ({ name: shortName(s.event), value: s.rate }))} />
      </section>

      <section aria-label="Event-wise financial summary">
        <h2 className="mb-3 text-lg font-bold">Event-wise financial summary</h2>
        {live.length === 0 ? (
          <EmptyState title="No events yet" body="Create your first snack event to see performance here." href="/events/new" cta="Create event" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Event</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead>Paid</TableHead>
                <TableHead>Collected</TableHead>
                <TableHead>Expenses</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {live.slice(0, 8).map((s) => (
                <TableRow key={s.event.id}>
                  <TableCell>
                    <Link href={`/events/${s.event.id}/settlement`} className="font-semibold hover:text-primary">{s.event.dish_name}</Link>
                    <p className="text-xs text-muted-foreground">{formatDate(s.event.event_date, tz)}</p>
                  </TableCell>
                  <TableCell>{s.joined}</TableCell>
                  <TableCell>{s.paid} ({s.rate}%)</TableCell>
                  <TableCell className="font-semibold text-success">{formatMoney(s.collected, s.event.currency)}</TableCell>
                  <TableCell>{formatMoney(s.expenses, s.event.currency)}</TableCell>
                  <TableCell><EventStatusBadge status={s.event.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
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
          <CardHeader><CardTitle>Recent activity</CardTitle></CardHeader>
          <CardContent>
            {activity.length === 0 ? <p className="text-sm text-muted-foreground">Nothing yet.</p> : (
              <ul className="space-y-2 text-sm">
                {activity.map((a, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate">{a.actor ? `${a.actor}: ` : ""}{a.action.replace(/^event\.status\./, "event → ").replaceAll(".", " ").replaceAll("_", " ")}</span>
                    <span className="shrink-0 text-muted-foreground">{timeAgo(a.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

async function ParticipantDashboard() {
  const { user, active, profile } = await requireOrgContext();
  const tz = active.organizations.timezone;
  const [all, mine] = await Promise.all([listEvents(active.org_id, false, "all", ""), listMyPayments(user.id, active.org_id)]);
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
              <li key={e.id}>
                <Link href={`/events/${e.id}`}>
                  <Card className="p-4 hover:border-primary">
                    <div className="flex items-start justify-between gap-2"><p className="text-xl font-bold">{e.dish_name}</p><EventStatusBadge status={e.status} /></div>
                    <p className="text-sm text-muted-foreground">{formatDate(e.event_date, tz)} · serving {formatTime(e.serving_time, tz)} · {e.location}</p>
                    <div className="mt-3 flex items-center justify-between"><span className="font-heading text-xl font-extrabold">{e.is_free || Number(e.contribution_amount) === 0 ? "Free" : formatMoney(e.contribution_amount, e.currency)}</span>{p ? <PaymentStatusBadge status={p.status} /> : <span className="text-sm font-semibold text-primary">View and join</span>}</div>
                  </Card>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
