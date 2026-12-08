import type { Metadata } from "next";
import { Paperclip, Trash2 } from "lucide-react";
import { requireManager } from "@/lib/auth";
import { getEvent, getEventSummary, getExpenses } from "@/features/events/queries";
import { signedUrl } from "@/lib/storage";
import { deleteExpenseAction } from "@/features/expenses/actions";
import { AddExpenseForm, EXPENSE_CATEGORIES } from "@/features/expenses/forms";
import { loadOrganizers } from "../../event-defaults";
import { Stat } from "@/components/shared/common";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { financials } from "@/lib/stats";
import { formatDate, formatMoney } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Expenses" };

export default async function ExpensesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { active } = await requireManager();
  const e = await getEvent(id);
  const [expenses, { summary }, people] = await Promise.all([getExpenses(id), getEventSummary(e), loadOrganizers(active.org_id)]);
  const fin = financials(summary.confirmed, expenses.reduce((s, x) => s + Number(x.amount), 0));
  const links = new Map<string, { url: string; name: string }[]>();
  for (const x of expenses) {
    for (const a of x.attachments ?? []) {
      const url = await signedUrl(a.path, 300);
      if (url) links.set(x.id, [...(links.get(x.id) ?? []), { url, name: a.name }]);
    }
  }
  const who = new Map(people.map((p) => [p.id, p.name]));

  return (
    <div className="flex flex-col gap-5">
      <section className="grid grid-cols-3 gap-3">
        <Stat label="Collection" value={formatMoney(fin.collection, e.currency)} tone="success" hint="Verified payments" />
        <Stat label="Expenses" value={formatMoney(fin.expenses, e.currency)} />
        <Stat label="Remaining" value={formatMoney(fin.balance, e.currency)} tone={fin.balance < 0 ? "danger" : undefined} hint={fin.balance < 0 ? "Spent more than collected" : undefined} />
      </section>
      <p className="-mt-2 text-xs text-muted-foreground">The remaining balance is a record, not an automatic refund or payout. Decide with your team what to do with it.</p>

      <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
        <Card><CardHeader><CardTitle>Add expense</CardTitle></CardHeader><CardContent><AddExpenseForm eventId={id} people={people} today={new Date().toISOString().slice(0, 10)} /></CardContent></Card>
        <Card>
          <CardHeader><CardTitle>Recorded expenses</CardTitle></CardHeader>
          <CardContent>
            {expenses.length === 0 ? <p className="text-sm text-muted-foreground">Nothing recorded yet.</p> : (
              <ul className="divide-y divide-border">
                {expenses.map((x) => (
                  <li key={x.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{x.description}</p>
                      <p className="text-xs text-muted-foreground">{EXPENSE_CATEGORIES[x.category] ?? x.category} · {formatDate(x.purchase_date, active.organizations.timezone)}{x.paid_by ? ` · paid by ${who.get(x.paid_by) ?? "member"}` : ""}</p>
                      {x.notes ? <p className="text-xs">{x.notes}</p> : null}
                      {(links.get(x.id) ?? []).map((l) => <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary"><Paperclip className="size-3" aria-hidden /> {l.name}</a>)}
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="font-bold">{formatMoney(x.amount, e.currency)}</span>
                      <form action={deleteExpenseAction}><input type="hidden" name="expense_id" value={x.id} /><input type="hidden" name="event_id" value={id} /><Button type="submit" variant="ghost" size="icon" aria-label={`Delete ${x.description}`}><Trash2 /></Button></form>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
