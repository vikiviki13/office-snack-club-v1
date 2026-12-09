import type { Metadata } from "next";
import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { PageHeader, EmptyState } from "@/components/shared/common";
import { EventStatusBadge, DemoBadge } from "@/components/shared/badges";
import { Card } from "@/components/ui/card";
import { loadOrgStats } from "@/lib/db/queries";
import { formatDate, formatMoney } from "@/lib/utils/format";
import { CurrencyAmounts } from "@/components/shared/currency-amounts";

export const metadata: Metadata = { title: "Reports and history" };

export default async function ReportsPage() {
  const { active } = await requireManager();
  const rows = await loadOrgStats(active.org_id, 60);
  return (
    <>
      <PageHeader title="Reports and history" description="Every event with its participation, collection and spending." />
      {rows.length === 0 ? <EmptyState title="No events yet" body="Reports appear after your first event." /> : (
        <ul className="flex flex-col gap-3">
          {rows.map((r) => (
            <li key={r.event.id}>
              <Link href={`/events/${r.event.id}`}>
                <Card className="p-4 hover:border-primary">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0"><p className="font-bold">{r.event.dish_name} <span className="text-sm font-normal text-muted-foreground">· {formatDate(r.event.event_date, active.organizations.timezone)}</span></p></div>
                    <div className="flex items-center gap-2">{r.event.is_demo ? <DemoBadge /> : null}<EventStatusBadge status={r.event.status} /></div>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
                    <div><dt className="text-xs text-muted-foreground">Joined</dt><dd className="font-semibold">{r.joined}</dd></div>
                    <div><dt className="text-xs text-muted-foreground">Paid</dt><dd className="font-semibold">{r.paid} ({r.rate}%)</dd></div>
                    <div><dt className="text-xs text-muted-foreground">Collected</dt><dd className="font-semibold"><CurrencyAmounts totals={r.collectedByCurrency} /></dd></div>
                    <div><dt className="text-xs text-muted-foreground">Expenses</dt><dd className="font-semibold"><CurrencyAmounts totals={r.expensesByCurrency} /></dd></div>
                    <div><dt className="text-xs text-muted-foreground">Remaining ({r.event.currency})</dt><dd className={r.collected - r.expenses < 0 ? "font-semibold text-danger" : "font-semibold"}>{formatMoney(r.collected - r.expenses, r.event.currency)}</dd></div>
                  </dl>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
