import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Lock } from "lucide-react";
import { requireManager } from "@/lib/auth";
import { getEvent, getEventSummary, getExpenses } from "@/features/events/queries";
import { listEventSettlements, listOrgPayments, listOrgRefunds } from "@/lib/db/queries";
import { finalizeSettlementAction, saveSettlementReviewAction } from "@/features/events/actions";
import { Flash, Stat } from "@/components/shared/common";
import { Badge } from "@/components/ui/badge";
import { SubmitButton } from "@/components/shared/submit-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { can } from "@/lib/permissions";
import { computeEventSettlement } from "@/lib/stats";
import { formatDateTime, formatMoney } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Financial Settlement" };

export default async function EventSettlementPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string; closed?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { active, profile } = await requireManager();
  const tz = active.organizations.timezone;
  const isAdmin = can(active.role, "org.settings", profile.is_super_admin);

  const e = await getEvent(id);
  const [{ summary }, allPays, refunds, expenses, settlements] = await Promise.all([
    getEventSummary(e),
    listOrgPayments(e.org_id),
    listOrgRefunds(e.org_id, id),
    getExpenses(id),
    listEventSettlements(id),
  ]);

  const eventPays = allPays.filter((p) => p.event_id === id);
  const latest = settlements[0] ?? null;
  const isClosed = latest?.status === "closed";

  // Never silently recalculate a closed settlement's primary display; show its frozen snapshot!
  const liveEval = computeEventSettlement(eventPays, refunds, expenses, summary.expected);
  const m = isClosed ? latest.snapshot : liveEval.metrics;

  return (
    <div className="flex flex-col gap-5">
      <Flash
        error={sp.error}
        message={
          sp.closed
            ? "Settlement finalized and event closed."
            : sp.saved
              ? "Settlement review version saved."
              : undefined
        }
      />

      {isClosed ? (
        <div className="flex items-center gap-3 rounded-2xl bg-success-soft p-4 text-sm text-success">
          <Lock className="size-5 shrink-0" aria-hidden />
          <div>
            <p className="font-bold">Settlement closed (Version {latest.version})</p>
            <p>Finalized on {latest.closed_at ? formatDateTime(latest.closed_at, tz) : "—"}. Figures below reflect the locked settlement snapshot.</p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader><CardTitle className="text-base">Collection</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Expected collection</span><span className="font-semibold">{formatMoney(m.expectedCollection, e.currency)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Verified payments</span><span className="font-semibold text-success">{formatMoney(m.verifiedPayments, e.currency)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Completed refunds</span><span className="font-semibold text-danger">-{formatMoney(m.completedRefunds, e.currency)}</span></div>
            <div className="flex justify-between border-t border-border pt-2 font-bold"><span>Net collection</span><span>{formatMoney(m.netCollection, e.currency)}</span></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Expenses</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Submitted / pending</span><span className="font-semibold">{formatMoney(m.submittedExpenses, e.currency)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Approved expenses</span><span className="font-semibold">{formatMoney(m.approvedExpenses, e.currency)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Paid expenses</span><span className="font-semibold text-success">{formatMoney(m.paidExpenses, e.currency)}</span></div>
            <div className="flex justify-between border-t border-border pt-2"><span className="text-muted-foreground">Total pending review</span><span className="font-semibold">{formatMoney(m.pendingExpenses, e.currency)}</span></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Reimbursements</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Total obligations</span><span className="font-semibold">{formatMoney(m.totalReimbursementObligations, e.currency)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Reimbursements paid</span><span className="font-semibold text-success">{formatMoney(m.reimbursementsPaid, e.currency)}</span></div>
            <div className="flex justify-between border-t border-border pt-2 font-bold">
              <span>Outstanding reimbursements</span>
              <span className={m.outstandingReimbursements > 0 ? "text-warning" : ""}>{formatMoney(m.outstandingReimbursements, e.currency)}</span>
            </div>
          </CardContent>
        </Card>
      </div>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Net collection" value={formatMoney(m.netCollection, e.currency)} hint="Verified − Completed refunds" />
        <Stat label="Actual outflows" value={formatMoney(m.paidExpenses, e.currency)} hint="Paid expenses & reimbursements" />
        <Stat label="Available cash balance" value={formatMoney(m.availableBalance, e.currency)} tone={m.availableBalance < 0 ? "danger" : "success"} hint="Net collection − Actual outflows" />
        <Stat label="Unpaid obligations" value={formatMoney(m.outstandingObligations, e.currency)} tone={m.outstandingObligations > 0 ? "warning" : undefined} hint="Approved but not yet paid" />
      </section>

      <p className="rounded-xl bg-muted px-4 py-3 text-xs text-muted-foreground">
        <strong>Accounting notice:</strong> A positive remaining balance is not classified as profit and is never distributed automatically. Unpaid approved obligations are tracked separately from actual cash outflows; decide surplus handling with your organization administrators.
      </p>

      {!isClosed ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle className="text-base">Closure readiness checks</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span>Payments awaiting verification</span>
                <Badge tone={liveEval.unverifiedPaymentCount === 0 ? "success" : "warning"}>{liveEval.unverifiedPaymentCount}</Badge>
              </div>
              <div className="flex items-center justify-between">
                <span>Open / incomplete refunds</span>
                <Badge tone={liveEval.openRefundCount === 0 ? "success" : "warning"}>{liveEval.openRefundCount}</Badge>
              </div>
              <div className="flex items-center justify-between">
                <span>Expenses pending review</span>
                <Badge tone={liveEval.pendingExpenseCount === 0 ? "success" : "warning"}>{liveEval.pendingExpenseCount}</Badge>
              </div>
              <div className="flex items-center justify-between">
                <span>Unpaid approved obligations</span>
                <Badge tone={m.outstandingObligations === 0 ? "success" : "warning"}>{formatMoney(m.outstandingObligations, e.currency)}</Badge>
              </div>

              {liveEval.closureBlockers.length > 0 ? (
                <div className="mt-3 flex items-start gap-2 rounded-xl bg-warning-soft p-3 text-xs">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <div>
                    <p className="font-bold">Resolve before closing:</p>
                    <p>{liveEval.closureBlockers.join(" · ")}</p>
                    <div className="mt-1 flex gap-3 font-semibold text-primary">
                      <Link href={`/events/${id}/payments`}>Payments & Refunds</Link>
                      <Link href={`/events/${id}/expenses`}>Expenses</Link>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-3 flex items-center gap-2 rounded-xl bg-success-soft p-3 text-xs text-success">
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span>All underlying payment, refund, and expense reviews are clear for closure.</span>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Reconciliation & closure</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <form action={saveSettlementReviewAction} className="space-y-3">
                <input type="hidden" name="event_id" value={id} />
                <label className="block text-xs font-semibold text-muted-foreground">
                  Settlement status
                  <Select name="status" defaultValue={latest?.status ?? "in_progress"} className="mt-1">
                    <option value="not_started">Not Started</option>
                    <option value="in_progress">In Progress</option>
                    <option value="pending_review">Pending Review</option>
                    <option value="reconciliation_required">Reconciliation Required</option>
                    <option value="reconciled">Reconciled</option>
                  </Select>
                </label>
                <Input name="discrepancies" defaultValue={latest?.discrepancies ?? ""} placeholder="Any discrepancies identified (optional)" />
                <Textarea name="notes" rows={2} defaultValue={latest?.notes ?? ""} placeholder="Settlement notes & surplus decision" />
                <Input name="exception_reason" defaultValue={latest?.exception_reason ?? ""} placeholder="Documented exception reason (if closing with unpaid obligations)" />
                <div className="flex flex-wrap gap-2">
                  <SubmitButton variant="outline">Save review version</SubmitButton>
                  {isAdmin ? (
                    <SubmitButton formAction={finalizeSettlementAction}>Confirm & close settlement</SubmitButton>
                  ) : null}
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <Card>
        <CardHeader><CardTitle>Settlement history ({settlements.length})</CardTitle></CardHeader>
        <CardContent>
          {settlements.length === 0 ? (
            <p className="text-sm text-muted-foreground">No settlement versions saved yet.</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {settlements.map((s) => (
                <li key={s.id} className="space-y-1 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold">
                      Version {s.version} · Net {formatMoney(s.snapshot.netCollection, e.currency)} · Available {formatMoney(s.snapshot.availableBalance, e.currency)}
                    </p>
                    <Badge tone={s.status === "closed" ? "success" : s.status === "reconciled" ? "brand" : "warning"}>
                      {s.status.replaceAll("_", " ")}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Saved {formatDateTime(s.created_at, tz)}
                    {s.closed_at ? ` · Closed ${formatDateTime(s.closed_at, tz)}` : ""}
                  </p>
                  {s.discrepancies ? <p className="text-xs text-warning">Discrepancies: {s.discrepancies}</p> : null}
                  {s.notes ? <p className="text-xs">{s.notes}</p> : null}
                  {s.exception_reason ? <p className="text-xs text-muted-foreground">Exception: {s.exception_reason}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
