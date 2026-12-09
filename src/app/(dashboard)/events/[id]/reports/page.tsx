import type { Metadata } from "next";
import { requireManager } from "@/lib/auth";
import { getEvent, getEventSummary, getExpenses } from "@/features/events/queries";
import { setEventStatusAction } from "@/features/events/actions";
import { Stat } from "@/components/shared/common";
import { SubmitButton } from "@/components/shared/submit-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { financials } from "@/lib/stats";
import { formatMoney } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Event reports" };

export default async function EventReportsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireManager();
  const e = await getEvent(id);
  const [{ summary }, expenses] = await Promise.all([getEventSummary(e), getExpenses(id)]);
  const totalExpenses = expenses.reduce((s, x) => s + Number(x.amount), 0);
  const fin = financials(summary.confirmed, totalExpenses);
  const canReconcile = ["distribution_completed", "completed"].includes(e.status);

  return (
    <div className="flex flex-col gap-5">
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Joined" value={summary.joined} />
        <Stat label="Payment rate" value={`${summary.successRate}%`} tone="success" />
        <Stat label="Confirmed collection" value={formatMoney(fin.collection, e.currency)} />
        <Stat label="Total expenses" value={formatMoney(fin.expenses, e.currency)} />
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Financial summary</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Expected collection ({summary.joined} participants)</span>
            <span className="font-semibold">{formatMoney(summary.expected, e.currency)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Confirmed collection ({summary.paid} paid)</span>
            <span className="font-semibold text-success">{formatMoney(fin.collection, e.currency)}</span>
          </div>
          {e.estimated_budget != null ? (
            <div className="flex justify-between">
              <span className="text-muted-foreground">Estimated budget</span>
              <span className="font-semibold">{formatMoney(e.estimated_budget, e.currency)}</span>
            </div>
          ) : null}
          <div className="flex justify-between">
            <span className="text-muted-foreground">Recorded expenses ({expenses.length} items)</span>
            <span className="font-semibold">{formatMoney(fin.expenses, e.currency)}</span>
          </div>
          <div className="flex justify-between border-t border-border pt-2 font-bold">
            <span>Net balance</span>
            <span className={fin.balance < 0 ? "text-danger" : "text-success"}>{formatMoney(fin.balance, e.currency)}</span>
          </div>
        </CardContent>
      </Card>

      {canReconcile ? (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-5">
            <p className="text-sm">Ready to finalize financial reconciliation for this event?</p>
            <form action={setEventStatusAction}>
              <input type="hidden" name="event_id" value={id} />
              <input type="hidden" name="status" value="financial_reconciliation" />
              <SubmitButton>Mark financial reconciliation</SubmitButton>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
