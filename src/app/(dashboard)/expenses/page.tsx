import type { Metadata } from "next";
import { Paperclip, Trash2 } from "lucide-react";
import { requireManager } from "@/lib/auth";
import { listEvents, listExpenseCategories, listOrgExpenses, listOrganizers } from "@/lib/db/queries";
import { signedUrl } from "@/lib/storage";
import {
  addExpenseCategoryAction,
  approveExpenseAction,
  deleteExpenseAction,
  deleteExpenseCategoryAction,
  recordReimbursementAction,
  rejectExpenseAction,
  submitExpenseAction,
} from "@/features/expenses/actions";
import { AddExpenseForm, EditExpenseForm, EXPENSE_CATEGORIES } from "@/features/expenses/forms";
import { EmptyState, Flash, PageHeader, Stat } from "@/components/shared/common";
import { Badge } from "@/components/ui/badge";
import { SubmitButton } from "@/components/shared/submit-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { can } from "@/lib/permissions";
import { fromMinor, summarizeExpenseBudget, toMinor } from "@/lib/stats";
import { formatDate, formatMoney, todayInTz } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Expenses & Reimbursements" };

export default async function OrgExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const sp = await searchParams;
  const { active, profile } = await requireManager();
  const tz = active.organizations.timezone;
  const today = todayInTz(tz);
  const isAdmin = can(active.role, "org.settings", profile.is_super_admin);

  const [expenses, events, categories, people] = await Promise.all([
    listOrgExpenses(active.org_id),
    listEvents(active.org_id, true, "all", today),
    listExpenseCategories(active.org_id),
    listOrganizers(active.org_id),
  ]);

  const totalEstBudget = events.reduce((s, e) => s + Number(e.estimated_budget ?? 0), 0);
  const budget = summarizeExpenseBudget(totalEstBudget, expenses);

  const links = new Map<string, { url: string; name: string }[]>();
  await Promise.all(
    expenses.slice(0, 50).map(async (x) => {
      for (const a of x.attachments ?? []) {
        const url = await signedUrl(a.path, 300);
        if (url) links.set(x.id, [...(links.get(x.id) ?? []), { url, name: a.name }]);
      }
    }),
  );

  return (
    <>
      <PageHeader
        title="Expenses & Reimbursements"
        description="Track event spending, approval status, receipts, and member reimbursements."
      />
      <Flash error={sp.error} />

      <section className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Estimated budget" value={formatMoney(budget.estimatedBudget)} />
        <Stat label="Approved expenses" value={formatMoney(budget.approvedExpenses)} tone="success" />
        <Stat label="Pending approval" value={formatMoney(budget.pendingExpenses)} tone="warning" />
        <Stat label="Actual reimbursed" value={formatMoney(budget.actualPaidExpenses)} hint={`Utilization ${budget.budgetUtilizationPct}%`} />
      </section>

      <div className="grid gap-6 lg:grid-cols-[420px_1fr]">
        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader><CardTitle>Record expense</CardTitle></CardHeader>
            <CardContent>
              <AddExpenseForm
                events={events.map((e) => ({ id: e.id, label: `${e.dish_name} (${e.event_date})` }))}
                categories={categories}
                people={people}
                today={today}
              />
            </CardContent>
          </Card>

          {isAdmin ? (
            <Card>
              <CardHeader><CardTitle>Expense categories</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <form action={addExpenseCategoryAction} className="flex gap-2">
                  <Input name="name" required placeholder="New category (e.g. Decorations)" />
                  <SubmitButton size="sm" variant="outline">Add</SubmitButton>
                </form>
                <ul className="divide-y divide-border text-sm">
                  {categories.map((c) => (
                    <li key={c.id} className="flex items-center justify-between py-1.5">
                      <span>{c.name}</span>
                      {!c.id.startsWith("def-") ? (
                        <form action={deleteExpenseCategoryAction}>
                          <input type="hidden" name="category_id" value={c.id} />
                          <Button type="submit" size="icon" variant="ghost" aria-label={`Delete ${c.name}`}><Trash2 className="size-3.5" /></Button>
                        </form>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>

        <Card>
          <CardHeader><CardTitle>All expenses ({expenses.length})</CardTitle></CardHeader>
          <CardContent>
            {expenses.length === 0 ? (
              <EmptyState title="No expenses recorded" body="Add an expense on the left to start tracking receipts and reimbursements." />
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
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold">{x.description}</p>
                          <p className="text-xs text-muted-foreground">
                            {x.event?.dish_name ?? "Event"} · {EXPENSE_CATEGORIES[x.category] ?? x.category} · {formatDate(x.purchase_date, tz)}
                            {x.paidByName ? ` · Paid by ${x.paidByName}` : ""}
                            {x.createdByName ? ` · Submitted by ${x.createdByName}` : ""}
                          </p>
                          {x.rejection_reason ? <p className="text-xs text-danger">Rejected: {x.rejection_reason}</p> : null}
                          {x.reimbursement_reference ? (
                            <p className="text-xs text-muted-foreground">Reimbursed {formatMoney(reimbursedAmt)} · Ref: {x.reimbursement_reference}</p>
                          ) : null}
                          {(links.get(x.id) ?? []).map((l) => (
                            <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary">
                              <Paperclip className="size-3" /> {l.name}
                            </a>
                          ))}
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className="font-bold">{formatMoney(x.amount)}</span>
                          <div className="flex gap-1">
                            <Badge tone={appStatus === "approved" || appStatus === "paid" ? "success" : appStatus === "rejected" ? "danger" : "warning"}>
                              {appStatus.replaceAll("_", " ")}
                            </Badge>
                            <Badge tone={payStatus === "paid" ? "success" : payStatus === "partially_reimbursed" ? "brand" : "neutral"}>
                              {payStatus.replaceAll("_", " ")}
                            </Badge>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {["draft", "rejected"].includes(appStatus) ? (
                          <form action={submitExpenseAction}>
                            <input type="hidden" name="expense_id" value={x.id} />
                            <SubmitButton size="sm" variant="outline">Submit for approval</SubmitButton>
                          </form>
                        ) : null}
                        {isAdmin && ["draft", "submitted", "pending_approval"].includes(appStatus) ? (
                          <>
                            <form action={approveExpenseAction}>
                              <input type="hidden" name="expense_id" value={x.id} />
                              <SubmitButton size="sm">Approve</SubmitButton>
                            </form>
                            <form action={rejectExpenseAction} className="flex gap-1">
                              <input type="hidden" name="expense_id" value={x.id} />
                              <Input name="reason" required minLength={3} placeholder="Reject reason" className="min-h-8 w-36 text-xs" />
                              <SubmitButton size="sm" variant="danger">Reject</SubmitButton>
                            </form>
                          </>
                        ) : null}
                        {isAdmin && appStatus === "approved" && outstanding > 0 ? (
                          <form action={recordReimbursementAction} className="flex flex-wrap gap-1.5">
                            <input type="hidden" name="expense_id" value={x.id} />
                            <Input name="amount" type="number" step="0.01" min="0.01" max={outstanding} defaultValue={outstanding} className="min-h-8 w-24 text-xs" />
                            <Input name="reimbursement_reference" required minLength={3} placeholder="Payout UTR/Ref" className="min-h-8 w-32 text-xs" />
                            <Input name="reimbursement_date" type="date" defaultValue={today} className="min-h-8 w-32 text-xs" />
                            <SubmitButton size="sm" variant="outline">Record payout</SubmitButton>
                          </form>
                        ) : null}
                        {appStatus !== "paid" && (isAdmin || appStatus !== "approved") ? (
                          <EditExpenseForm
                            expense={{
                              id: x.id,
                              category: x.category,
                              description: x.description,
                              amount: x.amount,
                              purchase_date: x.purchase_date,
                              payment_method: x.payment_method,
                              notes: x.notes,
                            }}
                            categories={categories}
                          />
                        ) : null}
                        {appStatus !== "paid" ? (
                          <form action={deleteExpenseAction}>
                            <input type="hidden" name="expense_id" value={x.id} />
                            <input type="hidden" name="event_id" value="" />
                            <Button type="submit" size="icon" variant="ghost" aria-label={`Delete ${x.description}`}><Trash2 className="size-4" /></Button>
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
    </>
  );
}
