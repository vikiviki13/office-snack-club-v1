import type { Metadata } from "next";
import Link from "next/link";
import { requireOrgContext } from "@/lib/auth";
import { PageHeader, Stat, EmptyState } from "@/components/shared/common";
import { EventStatusBadge, PaymentStatusBadge, DemoBadge } from "@/components/shared/badges";
import { BarCard, LineCard } from "@/components/shared/charts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { countMembers, listEvents, listMonthlyExpenses, listMyPayments, listRecentActivity, listRecentPayments, loadOrgStats } from "@/lib/db/queries";
import { formatDate, formatMoney, formatTime, timeAgo } from "@/lib/utils/format";
import type { SnackEvent } from "@/types";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const ctx = await requireOrgContext();
  return ctx.isManager ? <ManagerDashboard /> : <ParticipantDashboard />;
}

async function ManagerDashboard() {
  const { active, profile } = await requireOrgContext();
  const tz = active.organizations.timezone;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  const [stats, memberCount, recent, activity, exps] = await Promise.all([
    loadOrgStats(active.org_id, 12), countMembers(active.org_id), listRecentPayments(active.org_id, 6), listRecentActivity(active.org_id, 8), listMonthlyExpenses(active.org_id),
  ]);

  const live = stats.filter((s) => !["cancelled"].includes(s.event.status));
  const todays = live.filter((s) => s.event.event_date === today);
  const upcoming = live.filter((s) => s.event.event_date > today);
  const totalParticipants = live.reduce((s, r) => s + r.joined, 0);
  const confirmed = live.reduce((s, r) => s + r.paid, 0);
  const pending = live.reduce((s, r) => s + Math.max(0, r.joined - r.paid), 0);
  const collection = live.reduce((s, r) => s + r.collected, 0);
  const chron = [...live].reverse();
  const shortName = (e: SnackEvent) => `${e.dish_name.slice(0, 10)} ${e.event_date.slice(5)}`;
  const monthly = new Map<string, number>();
  for (const x of exps) monthly.set(x.purchase_date.slice(0, 7), (monthly.get(x.purchase_date.slice(0, 7)) ?? 0) + Number(x.amount));
  const monthData = [...monthly.entries()].sort().slice(-6).map(([k, v]) => ({ name: k, value: Math.round(v) }));
  const anyDemo = live.some((s) => s.event.is_demo);

  return (
    <>
      <PageHeader title={`Hello, ${profile?.full_name.split(" ")[0] || "there"}`} description="Here’s how snack club is doing." actions={<Link href="/events/new" className={buttonVariants()}>New event</Link>} />
      {anyDemo ? <p className="mb-4 rounded-xl bg-warning-soft px-3 py-2 text-sm font-medium">You’re looking at demo data. Payments marked “Demo data” are samples, not real transactions.</p> : null}

      <section aria-label="Key numbers" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Today’s events" value={todays.length} />
        <Stat label="Upcoming" value={upcoming.length} />
        <Stat label="Members" value={memberCount} />
        <Stat label="Total participants" value={totalParticipants} />
        <Stat label="Confirmed payments" value={confirmed} tone="success" />
        <Stat label="Pending payments" value={pending} tone="warning" />
        <Stat label="Total collection" value={formatMoney(collection)} hint="Verified payments only" />
        <Stat label="Avg payment success" value={`${live.length ? Math.round(live.reduce((s, r) => s + r.rate, 0) / live.length) : 0}%`} />
      </section>

      {todays.length ? (
        <section className="mt-6" aria-label="Today">
          <h2 className="mb-2 text-lg font-bold">Today</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {todays.map((s) => (
              <Link key={s.event.id} href={`/events/${s.event.id}`}><Card className="p-4 hover:border-primary">
                <div className="flex items-start justify-between gap-2"><p className="text-lg font-bold">{s.event.dish_name}</p><EventStatusBadge status={s.event.status} /></div>
                <p className="text-sm text-muted-foreground">Serving {formatTime(s.event.serving_time, tz)} · {s.event.location}</p>
                <p className="mt-2 text-sm"><strong>{s.joined}</strong> joined · <strong className="text-success">{s.paid}</strong> paid · {formatMoney(s.collected)}</p>
              </Card></Link>
            ))}
          </div>
        </section>
      ) : null}

      <section aria-label="Charts" className="mt-6 grid gap-4 md:grid-cols-2">
        <BarCard title="Participation by event" data={chron.map((s) => ({ name: shortName(s.event), value: s.joined }))} />
        <BarCard title="Collection by event" prefix="₹" data={chron.map((s) => ({ name: shortName(s.event), value: s.collected }))} />
        <BarCard title="Monthly snack expenses" prefix="₹" data={monthData} empty="Record expenses to see this chart" />
        <LineCard title="Payment success rate" suffix="%" data={chron.map((s) => ({ name: shortName(s.event), value: s.rate }))} />
      </section>

      <section className="mt-6 grid gap-4 lg:grid-cols-2">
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
