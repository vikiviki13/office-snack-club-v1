import type { Metadata } from "next";
import { MessageCircle } from "lucide-react";
import { requireManager } from "@/lib/auth";
import { getEvent, getEventSummary } from "@/features/events/queries";
import { countDuplicateAttempts, listOrgPayments, listOrgRefunds } from "@/lib/db/queries";
import { signedUrl } from "@/lib/storage";
import {
  approveRefundAction,
  completeRefundAction,
  failRefundAction,
  processRefundAction,
  rejectPaymentAction,
  rejectRefundAction,
  requestRefundAction,
  requestResubmissionAction,
  verifyPaymentAction,
} from "@/features/payments/actions";
import { EmptyState, Flash, Stat } from "@/components/shared/common";
import { PaymentStatusBadge, DemoBadge } from "@/components/shared/badges";
import { Badge } from "@/components/ui/badge";
import { RealtimeRefresh } from "@/components/shared/realtime-refresh";
import { SubmitButton } from "@/components/shared/submit-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Button, buttonVariants } from "@/components/ui/button";
import { appUrl } from "@/lib/env";
import { paymentReminderMessage, waLink } from "@/lib/whatsapp/links";
import { formatDateTime, formatMoney } from "@/lib/utils/format";
import { PAYMENT_STATUS } from "@/components/shared/badges";
import { summarizePaymentLedger } from "@/lib/stats";
import type { PaymentStatus } from "@/types";

export const metadata: Metadata = { title: "Payments" };

export default async function PaymentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string; error?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { active } = await requireManager();
  const e = await getEvent(id);
  const tz = active.organizations.timezone;

  const [{ rows, summary }, dupCount, allOrgPays, refunds] = await Promise.all([
    getEventSummary(e),
    countDuplicateAttempts(id),
    listOrgPayments(e.org_id),
    listOrgRefunds(e.org_id, id),
  ]);

  const eventPays = allOrgPays.filter((p) => p.event_id === id);
  const payFullById = new Map(eventPays.map((p) => [p.id, p]));
  const completedRefunds = refunds.filter((r) => r.status === "completed");
  const ledger = summarizePaymentLedger(eventPays, completedRefunds, summary.expected);

  const filter = (sp.status ?? "all") as PaymentStatus | "all";
  const list = rows.filter((r) => r.status === "joined" && r.payment && (filter === "all" || r.payment.status === filter));

  const proofUrls = new Map<string, string>();
  await Promise.all(
    list
      .filter((r) => r.payment?.proof_path)
      .map(async (r) => {
        const url = await signedUrl(r.payment!.proof_path, 300);
        if (url) proofUrls.set(r.payment!.id, url);
      }),
  );

  const manual = e.payment_method === "manual";
  return (
    <div className="flex flex-col gap-5">
      <RealtimeRefresh collection="payments" where={[["org_id", e.org_id], ["event_id", id]]} />
      <Flash error={sp.error} />

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Expected collection" value={formatMoney(ledger.expectedCollection, e.currency)} />
        <Stat label="Gross verified" value={formatMoney(ledger.grossVerified, e.currency)} tone="success" />
        <Stat label="Refunds completed" value={formatMoney(ledger.totalRefundsCompleted, e.currency)} />
        <Stat label="Net collection" value={formatMoney(ledger.netCollection, e.currency)} tone="success" />
        <Stat label="Pending verification" value={formatMoney(ledger.pendingVerification, e.currency)} tone="warning" hint={`${summary.awaiting} awaiting`} />
        <Stat label="Rejected / failed" value={formatMoney(ledger.rejectedTotal, e.currency)} tone={summary.failed ? "danger" : undefined} />
        <Stat label="Outstanding" value={formatMoney(ledger.outstandingAmount, e.currency)} />
        <Stat label="Duplicate UTR alerts" value={dupCount} tone={dupCount ? "danger" : undefined} hint="Blocked at event/org scope" />
      </section>

      {!manual ? (
        <p className="rounded-xl bg-primary-soft px-3 py-2 text-sm">
          This event uses automated verification. Provider webhooks mark payments paid; use the tools below to reconcile exceptions by hand.
        </p>
      ) : null}

      <form method="get" className="flex gap-2" role="search">
        <Select name="status" defaultValue={filter} aria-label="Payment status" className="max-w-56">
          <option value="all">All statuses</option>
          {Object.entries(PAYMENT_STATUS).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </Select>
        <Button type="submit" variant="outline">Filter</Button>
      </form>

      {list.length === 0 ? (
        <EmptyState title="No payments to show" body="Payments appear here when people join the event." />
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((r) => {
            const p = r.payment!;
            const fullPay = payFullById.get(p.id);
            const history = fullPay?.submission_history ?? [];
            const canAct = ["pending", "awaiting_verification", "rejected", "failed", "expired"].includes(p.status);
            return (
              <li key={r.id}>
                <Card className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-bold">
                        {r.profiles?.full_name} {r.profiles?.employee_id ? <span className="text-xs font-normal text-muted-foreground">({r.profiles.employee_id})</span> : null}
                      </p>
                      <p className="text-xs text-muted-foreground">{r.profiles?.email} · {p.reference} · {formatMoney(p.amount, e.currency)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {p.is_demo ? <DemoBadge /> : null}
                      <PaymentStatusBadge status={p.status} />
                    </div>
                  </div>

                  {p.upi_txn_ref ? (
                    <p className="mt-2 text-sm">
                      UPI reference: <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[13px]">{p.upi_txn_ref}</code>
                      {p.submitted_at ? <span className="text-muted-foreground"> · submitted {formatDateTime(p.submitted_at, tz)}</span> : null}
                    </p>
                  ) : null}
                  {p.rejection_reason ? <p className="mt-1 text-sm text-danger">Reason: {p.rejection_reason}</p> : null}
                  {proofUrls.has(p.id) ? (
                    <a href={proofUrls.get(p.id)} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-sm font-semibold text-primary">
                      View proof (opens for 5 min)
                    </a>
                  ) : null}
                  {p.proof_path ? (
                    <p className="mt-1 text-xs text-muted-foreground">Proof is only evidence. Compare it with your bank or UPI app before verifying.</p>
                  ) : null}

                  {history.length > 0 ? (
                    <details className="mt-2 rounded-lg bg-muted/40 px-3 py-2 text-xs">
                      <summary className="cursor-pointer font-semibold">Submission history ({history.length})</summary>
                      <ul className="mt-1.5 space-y-1">
                        {history.map((h, i) => (
                          <li key={i} className="text-muted-foreground">
                            <strong className="text-foreground capitalize">{h.action.replaceAll("_", " ")}</strong> · {formatDateTime(h.timestamp, tz)}
                            {h.upi_txn_ref ? ` · UTR ${h.upi_txn_ref}` : ""}
                            {h.note ? ` · ${h.note}` : ""}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}

                  <div className="mt-3 flex flex-wrap items-start gap-2">
                    {canAct ? (
                      <form action={verifyPaymentAction}>
                        <input type="hidden" name="event_id" value={id} />
                        <input type="hidden" name="payment_id" value={p.id} />
                        <SubmitButton size="sm">{p.status === "awaiting_verification" ? "Verify as paid" : "Mark paid manually"}</SubmitButton>
                      </form>
                    ) : null}
                    {["pending", "awaiting_verification"].includes(p.status) ? (
                      <>
                        <details className="rounded-xl border border-border px-3 py-1.5">
                          <summary className="cursor-pointer text-[13px] font-semibold">Reject…</summary>
                          <form action={rejectPaymentAction} className="mt-2 flex gap-2">
                            <input type="hidden" name="event_id" value={id} />
                            <input type="hidden" name="payment_id" value={p.id} />
                            <Input name="reason" required minLength={3} maxLength={200} placeholder="Reason, e.g. amount not received" aria-label="Rejection reason" className="min-h-9" />
                            <SubmitButton size="sm" variant="danger">Reject</SubmitButton>
                          </form>
                        </details>
                        <details className="rounded-xl border border-border px-3 py-1.5">
                          <summary className="cursor-pointer text-[13px] font-semibold">Request resubmission…</summary>
                          <form action={requestResubmissionAction} className="mt-2 flex gap-2">
                            <input type="hidden" name="event_id" value={id} />
                            <input type="hidden" name="payment_id" value={p.id} />
                            <Input name="reason" required minLength={3} maxLength={200} placeholder="e.g. Blurry screenshot / wrong UTR" aria-label="Resubmission note" className="min-h-9" />
                            <SubmitButton size="sm" variant="outline">Request</SubmitButton>
                          </form>
                        </details>
                      </>
                    ) : null}
                    {p.status === "paid" ? (
                      <details className="rounded-xl border border-border px-3 py-1.5">
                        <summary className="cursor-pointer text-[13px] font-semibold">Request refund…</summary>
                        <form action={requestRefundAction} className="mt-2 flex flex-wrap gap-2">
                          <input type="hidden" name="event_id" value={id} />
                          <input type="hidden" name="payment_id" value={p.id} />
                          <Input name="amount" type="number" step="0.01" min="0.01" max={p.amount} defaultValue={p.amount} className="min-h-9 w-24" aria-label="Refund amount" />
                          <Input name="reason" required minLength={3} maxLength={300} placeholder="Refund reason" className="min-h-9 w-48" aria-label="Refund reason" />
                          <SubmitButton size="sm" variant="outline">Submit request</SubmitButton>
                        </form>
                      </details>
                    ) : null}
                    {["pending", "rejected"].includes(p.status) && r.profiles?.phone ? (
                      <a
                        className={buttonVariants({ variant: "soft", size: "sm" })}
                        target="_blank"
                        rel="noopener noreferrer"
                        href={waLink(paymentReminderMessage(e, r.profiles.full_name.split(" ")[0], `${appUrl()}/pay/${p.id}`, tz), r.profiles.phone)}
                      >
                        <MessageCircle /> Remind
                      </a>
                    ) : null}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Refund management ({refunds.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Manual refunds track offline UPI/bank transfers. Marking a refund completed does not automatically transfer money.
          </p>
          {refunds.length === 0 ? (
            <p className="text-sm text-muted-foreground">No refund requests for this event.</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {refunds.map((rf) => (
                <li key={rf.id} className="space-y-2 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-bold">{rf.payerName} · {formatMoney(rf.amount, rf.currency)}</p>
                      <p className="text-xs text-muted-foreground">
                        {rf.payment_reference} · {rf.reason}
                        {rf.refund_reference ? ` · Refund ref: ${rf.refund_reference}` : ""}
                        {rf.failure_reason ? ` · Note: ${rf.failure_reason}` : ""}
                      </p>
                    </div>
                    <Badge tone={rf.status === "completed" ? "success" : rf.status === "failed" || rf.status === "rejected" ? "danger" : "warning"}>
                      {rf.status} ({rf.mode})
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {rf.status === "requested" ? (
                      <>
                        <form action={approveRefundAction}>
                          <input type="hidden" name="event_id" value={id} />
                          <input type="hidden" name="refund_id" value={rf.id} />
                          <SubmitButton size="sm">Approve refund</SubmitButton>
                        </form>
                        <form action={rejectRefundAction} className="flex gap-1.5">
                          <input type="hidden" name="event_id" value={id} />
                          <input type="hidden" name="refund_id" value={rf.id} />
                          <Input name="reason" required minLength={3} placeholder="Reject reason" className="min-h-8 w-40 text-xs" />
                          <SubmitButton size="sm" variant="danger">Reject</SubmitButton>
                        </form>
                      </>
                    ) : null}
                    {rf.status === "approved" ? (
                      <form action={processRefundAction}>
                        <input type="hidden" name="event_id" value={id} />
                        <input type="hidden" name="refund_id" value={rf.id} />
                        <SubmitButton size="sm" variant="outline">Start processing</SubmitButton>
                      </form>
                    ) : null}
                    {["approved", "processing"].includes(rf.status) ? (
                      <form action={completeRefundAction} className="flex gap-1.5">
                        <input type="hidden" name="event_id" value={id} />
                        <input type="hidden" name="refund_id" value={rf.id} />
                        <Input name="refund_reference" required minLength={3} placeholder="Refund UTR / Ref" className="min-h-8 w-40 text-xs" />
                        <SubmitButton size="sm">Mark completed</SubmitButton>
                      </form>
                    ) : null}
                    {rf.status === "processing" ? (
                      <form action={failRefundAction} className="flex gap-1.5">
                        <input type="hidden" name="event_id" value={id} />
                        <input type="hidden" name="refund_id" value={rf.id} />
                        <Input name="reason" required minLength={3} placeholder="Failure reason" className="min-h-8 w-40 text-xs" />
                        <SubmitButton size="sm" variant="danger">Mark failed</SubmitButton>
                      </form>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
