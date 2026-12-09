import type { Metadata } from "next";
import Link from "next/link";
import { requireOrgContext } from "@/lib/auth";
import { listMyPayments } from "@/lib/db/queries";
import { PageHeader, EmptyState } from "@/components/shared/common";
import { PaymentStatusBadge, DemoBadge } from "@/components/shared/badges";
import { Card } from "@/components/ui/card";
import { formatCurrencyTotals, formatDate, formatMoney } from "@/lib/utils/format";
import { sumByCurrency } from "@/lib/stats";

export const metadata: Metadata = { title: "My payments" };

export default async function MyPayments() {
  const { user, active } = await requireOrgContext();
  const rows = await listMyPayments(user.id, active.org_id);
  const paid = sumByCurrency(rows.filter((r) => r.status === "paid").map((r) => ({ amount: Number(r.amount), currency: r.currency })));
  return (
    <>
      <PageHeader title="My payments" description={rows.length ? `${formatCurrencyTotals(paid)} confirmed across ${rows.filter((r) => r.status === "paid").length} events.` : "Your participation and payment history."} />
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
