import type { Metadata } from "next";
import Link from "next/link";
import { requireOrgContext } from "@/lib/auth";
import { listEvents, listMyPayments, listOrgPayments, listOrgRefunds } from "@/lib/db/queries";
import { PageHeader, EmptyState, Stat, Flash } from "@/components/shared/common";
import { PaymentStatusBadge, DemoBadge } from "@/components/shared/badges";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Button, buttonVariants } from "@/components/ui/button";
import { PAYMENT_STATUS } from "@/components/shared/badges";
import { summarizePaymentLedger } from "@/lib/stats";
import { formatDate, formatMoney, todayInTz } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Payments" };

export default async function PaymentsHubPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; event?: string; q?: string; status?: string; method?: string; from?: string; to?: string; error?: string }>;
}) {
  const sp = await searchParams;
  const ctx = await requireOrgContext();
  if (!ctx.isManager || sp.view === "mine") {
    return <MyPayments isManager={ctx.isManager} />;
  }

  const { active } = ctx;
  const tz = active.organizations.timezone;
  const today = todayInTz(tz);
  const [payments, refunds, events] = await Promise.all([
    listOrgPayments(active.org_id),
    listOrgRefunds(active.org_id),
    listEvents(active.org_id, true, "all", today),
  ]);

  const eventFilter = sp.event ?? "all";
  const statusFilter = sp.status ?? "all";
  const methodFilter = sp.method ?? "all";
  const q = (sp.q ?? "").trim().toLowerCase();
  const from = sp.from ?? "";
  const to = sp.to ?? "";

  const filtered = payments.filter((p) => {
    if (eventFilter !== "all" && p.event_id !== eventFilter) return false;
    if (statusFilter !== "all" && p.status !== statusFilter) return false;
    if (methodFilter !== "all" && (p.provider === "manual" || !p.provider ? "manual" : "automated") !== methodFilter) return false;
    if (from && p.created_at.slice(0, 10) < from) return false;
    if (to && p.created_at.slice(0, 10) > to) return false;
    if (q) {
      const hay = `${p.payer?.full_name ?? ""} ${p.payer?.email ?? ""} ${p.reference} ${p.upi_txn_ref ?? ""} ${p.event?.dish_name ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const filteredRefunds = refunds.filter((r) => eventFilter === "all" || r.event_id === eventFilter);
  const completedRefunds = filteredRefunds.filter((r) => r.status === "completed");
  const ledger = summarizePaymentLedger(filtered, completedRefunds);

  return (
    <>
      <PageHeader
        title="Payment dashboard"
        description="Organization-wide collection, verification, and refund ledger."
        actions={<Link href="/payments?view=mine" className={buttonVariants({ variant: "outline" })}>My payments</Link>}
      />
      <Flash error={sp.error} />

      <section aria-label="Financial summary" className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Expected collection" value={formatMoney(ledger.expectedCollection)} />
        <Stat label="Total submitted" value={formatMoney(ledger.totalSubmitted)} />
        <Stat label="Gross verified" value={formatMoney(ledger.grossVerified)} tone="success" />
        <Stat label="Refunds completed" value={formatMoney(ledger.totalRefundsCompleted)} />
        <Stat label="Net collection" value={formatMoney(ledger.netCollection)} tone="success" hint="Verified minus completed refunds" />
        <Stat label="Pending verification" value={formatMoney(ledger.pendingVerification)} tone="warning" />
        <Stat label="Rejected / failed" value={formatMoney(ledger.rejectedTotal)} tone={ledger.rejectedTotal ? "danger" : undefined} />
        <Stat label="Outstanding" value={formatMoney(ledger.outstandingAmount)} />
      </section>

      <form method="get" className="mb-5 grid gap-2 sm:grid-cols-3 lg:grid-cols-[1fr_170px_150px_130px_130px_130px_auto]" role="search">
        <Input name="q" defaultValue={sp.q} placeholder="Participant, ref, or UTR" aria-label="Search payments" />
        <Select name="event" defaultValue={eventFilter} aria-label="Event">
          <option value="all">All events</option>
          {events.map((ev) => (
            <option key={ev.id} value={ev.id}>{ev.dish_name} ({ev.event_date})</option>
          ))}
        </Select>
        <Select name="status" defaultValue={statusFilter} aria-label="Status">
          <option value="all">All statuses</option>
          {Object.entries(PAYMENT_STATUS).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </Select>
        <Select name="method" defaultValue={methodFilter} aria-label="Payment method">
          <option value="all">Any method</option>
          <option value="manual">Manual UPI</option>
          <option value="automated">Automated</option>
        </Select>
        <Input name="from" type="date" defaultValue={from} aria-label="From date" />
        <Input name="to" type="date" defaultValue={to} aria-label="To date" />
        <Button type="submit" variant="outline">Filter</Button>
      </form>

      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Payments ({filtered.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {filtered.length === 0 ? (
            <EmptyState title="No payments match" body="Adjust your filters or check back after participants join." />
          ) : (
            <ul className="divide-y divide-border">
              {filtered.slice(0, 100).map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0">
                    <Link href={`/events/${p.event_id}/payments`} className="font-bold hover:text-primary">
                      {p.payer?.full_name || "Participant"} · {p.event?.dish_name || "Event"}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {p.reference}{p.upi_txn_ref ? ` · UTR ${p.upi_txn_ref}` : ""} · {formatDate(p.created_at, tz)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{formatMoney(p.amount, p.currency)}</span>
                    {p.is_demo ? <DemoBadge /> : null}
                    <PaymentStatusBadge status={p.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Refund records ({filteredRefunds.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-3 text-xs text-muted-foreground">
            Manual refund records track offline UPI/bank transfers. Marking a refund completed does not automatically transfer money.
          </p>
          {filteredRefunds.length === 0 ? (
            <p className="text-sm text-muted-foreground">No refunds recorded.</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {filteredRefunds.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <p className="font-semibold">{r.payerName} · {formatMoney(r.amount, r.currency)}</p>
                    <p className="text-xs text-muted-foreground">{r.payment_reference} · {r.reason}{r.refund_reference ? ` · Ref: ${r.refund_reference}` : ""}</p>
                  </div>
                  <Badge tone={r.status === "completed" ? "success" : r.status === "failed" || r.status === "rejected" ? "danger" : "warning"}>
                    {r.status} ({r.mode})
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}

async function MyPayments({ isManager }: { isManager: boolean }) {
  const { user, active } = await requireOrgContext();
  const rows = await listMyPayments(user.id, active.org_id);
  const paid = rows.filter((r) => r.status === "paid").reduce((s, r) => s + Number(r.amount), 0);
  return (
    <>
      <PageHeader
        title="My payments"
        description={rows.length ? `${formatMoney(paid)} confirmed across ${rows.filter((r) => r.status === "paid").length} events.` : "Your participation and payment history."}
        actions={isManager ? <Link href="/payments" className={buttonVariants({ variant: "outline" })}>Org payment dashboard</Link> : null}
      />
      {rows.length === 0 ? <EmptyState title="No payments yet" body="Join a snack event and your payment will show up here." href="/events" cta="Browse events" /> : (
        <ul className="grid gap-3">
          {rows.map((r) => {
            const ev = r.event;
            return (
              <li key={r.id}>
                <Link href={`/pay/${r.id}`}>
                  <Card className="flex items-center justify-between gap-3 p-4 hover:border-primary">
                    <div className="min-w-0"><p className="truncate font-bold">{ev?.dish_name}</p><p className="text-xs text-muted-foreground">{ev ? formatDate(ev.event_date, active.organizations.timezone) : ""} · {r.reference}</p></div>
                    <div className="flex items-center gap-2"><span className="font-semibold">{formatMoney(r.amount, r.currency)}</span>{r.is_demo ? <DemoBadge /> : null}<PaymentStatusBadge status={r.status} /></div>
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
