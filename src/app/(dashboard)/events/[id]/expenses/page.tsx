import type { Metadata } from "next";
import { Paperclip, Trash2 } from "lucide-react";
import { requireManager } from "@/lib/auth";
import { getEvent, getEventSummary, getExpenses } from "@/features/events/queries";
import { listExpenseCategories } from "@/lib/db/queries";
import { signedUrl } from "@/lib/storage";
import {
  approveExpenseAction,
  deleteExpenseAction,
  recordReimbursementAction,
  rejectExpenseAction,
  submitExpenseAction,
} from "@/features/expenses/actions";
import { AddExpenseForm, EXPENSE_CATEGORIES } from "@/features/expenses/forms";
import { loadOrganizers } from "../../event-defaults";
import { Flash, Stat } from "@/components/shared/common";
import { Badge } from "@/components/ui/badge";
import { SubmitButton } from "@/components/shared/submit-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/permissions";
import { financials, fromMinor, summarizeExpenseBudget, toMinor } from "@/lib/stats";
import { formatDate, formatMoney, todayInTz } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Expenses" };

export default async function ExpensesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { active, profile } = await requireManager();
  const tz = active.organizations.timezone;
  const today = todayInTz(tz);
  const isAdmin = can(active.role, "org.settings", profile.is_super_admin);

  const e = await getEvent(id);
  const [expenses, { summary }, people, categories] = await Promise.all([
    getExpenses(id),
    getEventSummary(e),
    loadOrganizers(active.org_id),
    listExpenseCategories(active.org_id),
  ]);

  const budget = summarizeExpenseBudget(e.estimated_budget, expenses);
  const fin = financials(summary.confirmed, budget.approvedExpenses);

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
      <Flash error={sp.error} />
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Collection" value={formatMoney(fin.collection, e.currency)} tone="success" hint="Verified payments" />
        <Stat label="Est. budget" value={formatMoney(budget.estimatedBudget, e.currency)} />
        <Stat label="Approved expenses" value={formatMoney(budget.approvedExpenses, e.currency)} />
        <Stat label="Pending approval" value={formatMoney(budget.pendingExpenses, e.currency)} tone={budget.pendingExpenses ? "warning" : undefined} />
        <Stat label="Actual reimbursed" value={formatMoney(budget.actualPaidExpenses, e.currency)} />
        <Stat label="Budget variance" value={formatMoney(budget.budgetVariance, e.currency)} tone={budget.budgetVariance < 0 ? "danger" : "success"} hint={`${budget.budgetUtilizationPct}% utilized`} />
      </section>
      <p className="-mt-2 text-xs text-muted-foreground">
        Approval and reimbursement are tracked separately. Approving an expense does not mark it paid until reimbursement is recorded.
      </p>

      <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader><CardTitle>Add expense</CardTitle></CardHeader>
          <CardContent>
            <AddExpenseForm eventId={id} categories={categories} people={people} today={today} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Recorded expenses</CardTitle></CardHeader>
          <CardContent>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {expenses.map((x) => {
                  const appStatus = x.approval_status ?? "approved";
                  const payStatus = x.payment_status ?? (appStatus === "paid" ? "paid" : "unpaid");
                  const approvedAmt = x.approved_amount ?? x.amount;
                  const reimbursedAmt = x.reimbursed_amount ?? 0;
                  const outstanding = Math.max(0, fromMinor(toMinor(approvedAmt) - toMinor(reimbursedAmt)));
                  return (
                    <li key={x.id} className="space-y-2 py-3 text-sm">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold">{x.description}</p>
                          <p className="text-xs text-muted-foreground">
                            {EXPENSE_CATEGORIES[x.category] ?? x.category} · {formatDate(x.purchase_date, tz)}
                            {x.paid_by ? ` · paid by ${who.get(x.paid_by) ?? "member"}` : ""}
                          </p>
                          {x.notes ? <p className="text-xs">{x.notes}</p> : null}
                          {x.rejection_reason ? <p className="text-xs text-danger">Rejected: {x.rejection_reason}</p> : null}
                          {(links.get(x.id) ?? []).map((l) => (
                            <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary">
                              <Paperclip className="size-3" aria-hidden /> {l.name}
                            </a>
                          ))}
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <div className="flex items-center gap-1">
                            <span className="font-bold">{formatMoney(x.amount, e.currency)}</span>
                            {appStatus !== "paid" ? (
                              <form action={deleteExpenseAction}>
                                <input type="hidden" name="expense_id" value={x.id} />
                                <input type="hidden" name="event_id" value={id} />
                                <Button type="submit" variant="ghost" size="icon" aria-label={`Delete ${x.description}`}><Trash2 /></Button>
                              </form>
                            ) : null}
                          </div>
                          <div className="flex gap-1">
                            <Badge tone={appStatus === "approved" || appStatus === "paid" ? "success" : appStatus === "rejected" ? "danger" : "warning"}>
                              {appStatus.replaceAll("_", " ")}
                            </Badge>
                            <Badge tone={payStatus === "paid" ? "success" : "neutral"}>{payStatus.replaceAll("_", " ")}</Badge>
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {["draft", "rejected"].includes(appStatus) ? (
                          <form action={submitExpenseAction}>
                            <input type="hidden" name="event_id" value={id} />
                            <input type="hidden" name="expense_id" value={x.id} />
                            <SubmitButton size="sm" variant="outline">Submit</SubmitButton>
                          </form>
                        ) : null}
                        {isAdmin && ["draft", "submitted", "pending_approval"].includes(appStatus) ? (
                          <>
                            <form action={approveExpenseAction}>
                              <input type="hidden" name="event_id" value={id} />
                              <input type="hidden" name="expense_id" value={x.id} />
                              <SubmitButton size="sm">Approve</SubmitButton>
                            </form>
                            <form action={rejectExpenseAction} className="flex gap-1">
                              <input type="hidden" name="event_id" value={id} />
                              <input type="hidden" name="expense_id" value={x.id} />
                              <Input name="reason" required minLength={3} placeholder="Reject reason" className="min-h-8 w-32 text-xs" />
                              <SubmitButton size="sm" variant="danger">Reject</SubmitButton>
                            </form>
                          </>
                        ) : null}
                        {isAdmin && appStatus === "approved" && outstanding > 0 ? (
                          <form action={recordReimbursementAction} className="flex flex-wrap gap-1.5">
                            <input type="hidden" name="event_id" value={id} />
                            <input type="hidden" name="expense_id" value={x.id} />
                            <Input name="amount" type="number" step="0.01" min="0.01" max={outstanding} defaultValue={outstanding} className="min-h-8 w-20 text-xs" />
                            <Input name="reimbursement_reference" required minLength={3} placeholder="Ref" className="min-h-8 w-28 text-xs" />
                            <Input name="reimbursement_date" type="date" defaultValue={today} className="min-h-8 w-32 text-xs" />
                            <SubmitButton size="sm" variant="outline">Reimburse</SubmitButton>
                          </form>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
