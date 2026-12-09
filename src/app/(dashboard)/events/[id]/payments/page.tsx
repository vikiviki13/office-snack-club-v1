import type { Metadata } from "next";
import { MessageCircle } from "lucide-react";
import { requireManager } from "@/lib/auth";
import { getEvent, getEventSummary } from "@/features/events/queries";
import { countDuplicateAttempts } from "@/lib/db/queries";
import { signedUrl } from "@/lib/storage";
import { refundPaymentAction, rejectPaymentAction, verifyPaymentAction } from "@/features/payments/actions";
import { EmptyState, Flash, Stat } from "@/components/shared/common";
import { PaymentStatusBadge, DemoBadge } from "@/components/shared/badges";
import { RealtimeRefresh } from "@/components/shared/realtime-refresh";
import { SubmitButton } from "@/components/shared/submit-button";
import { ConfirmSubmit } from "@/components/shared/confirm-submit";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Button, buttonVariants } from "@/components/ui/button";
import { appUrl } from "@/lib/env";
import { paymentReminderMessage, waLink } from "@/lib/whatsapp/links";
import { formatCurrencyTotals, formatDateTime, formatMoney } from "@/lib/utils/format";
import { PAYMENT_STATUS } from "@/components/shared/badges";
import type { PaymentStatus } from "@/types";

export const metadata: Metadata = { title: "Payments" };

export default async function PaymentsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ status?: string; error?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { active } = await requireManager();
  const e = await getEvent(id);
  const tz = active.organizations.timezone;
  const [{ rows, summary }, dupCount] = await Promise.all([getEventSummary(e), countDuplicateAttempts(id)]);
  const filter = (sp.status ?? "all") as PaymentStatus | "all";
  const list = rows.filter((r) => r.status === "joined" && r.payment && (filter === "all" || r.payment.status === filter));

  // Short-lived signed links for private proof images
  const proofUrls = new Map<string, string>();
  await Promise.all(list.filter((r) => r.payment?.proof_path).map(async (r) => {
    const url = await signedUrl(r.payment!.proof_path, { orgId: e.org_id, resourceId: r.payment!.id }, 300);
    if (url) proofUrls.set(r.payment!.id, url);
  }));

  const manual = e.payment_method === "manual";
  return (
    <>
      <RealtimeRefresh collection="payments" where={[["org_id", e.org_id], ["event_id", id]]} />
      <Flash error={sp.error} />
      <section className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <Stat label="Participants" value={summary.joined} />
        <Stat label="Paid" value={summary.paid} tone="success" />
        <Stat label="Pending" value={summary.pending + summary.awaiting} tone="warning" hint={`${summary.awaiting} to verify`} />
        <Stat label="Expected collection" value={formatMoney(summary.expected, e.currency)} />
        <Stat label="Confirmed collection" value={formatCurrencyTotals(summary.confirmedByCurrency)} tone="success" />
        <Stat label="Failed or rejected" value={summary.failed} tone={summary.failed ? "danger" : undefined} />
        <Stat label="Duplicate alerts" value={dupCount} tone={dupCount ? "danger" : undefined} hint="Reused transaction references blocked" />
      </section>

      {!manual ? <p className="mb-4 rounded-xl bg-primary-soft px-3 py-2 text-sm">This event uses automated verification. Provider webhooks mark payments paid; use the tools below to reconcile exceptions by hand.</p> : null}

      <form method="get" className="mb-4 flex gap-2" role="search">
        <Select name="status" defaultValue={filter} aria-label="Payment status" className="max-w-56">
          <option value="all">All statuses</option>
          {Object.entries(PAYMENT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </Select>
        <Button type="submit" variant="outline">Filter</Button>
      </form>

      {list.length === 0 ? <EmptyState title="No payments to show" body="Payments appear here when people join the event." /> : (
        <ul className="flex flex-col gap-3">
          {list.map((r) => {
            const p = r.payment!;
            const canAct = ["pending", "awaiting_verification", "rejected", "failed", "expired"].includes(p.status);
            return (
              <li key={r.id}>
                <Card className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-bold">{r.profiles?.full_name}</p>
                      <p className="text-xs text-muted-foreground">{p.reference} · {formatMoney(p.amount, p.currency)}</p>
                    </div>
                    <div className="flex items-center gap-2">{p.is_demo ? <DemoBadge /> : null}<PaymentStatusBadge status={p.status} /></div>
                  </div>
                  {p.upi_txn_ref ? (
                    <p className="mt-2 text-sm">UPI reference: <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[13px]">{p.upi_txn_ref}</code>{p.submitted_at ? <span className="text-muted-foreground"> · submitted {formatDateTime(p.submitted_at, tz)}</span> : null}</p>
                  ) : null}
                  <p className="mt-1 text-xs text-muted-foreground">Method: {e.payment_method === "manual" ? "Manual UPI" : `Automated · ${p.provider ?? "provider"}`} · created {formatDateTime(p.created_at ?? r.joined_at, tz)}</p>
                  {p.provider_transaction_id ? <p className="mt-1 break-all text-sm">Provider transaction: <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[13px]">{p.provider_transaction_id}</code></p> : null}
                  {p.verified_at ? <p className="mt-1 text-xs text-muted-foreground">{p.verification_source === "provider" ? "Provider confirmed" : "Manually confirmed"} {formatDateTime(p.verified_at, tz)}</p> : null}
                  {p.rejection_reason ? <p className="mt-1 text-sm text-danger">Rejected: {p.rejection_reason}</p> : null}
                  {proofUrls.has(p.id) ? <a href={proofUrls.get(p.id)} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-sm font-semibold text-primary">View proof (opens for 5 min)</a> : null}
                  {p.proof_path ? <p className="mt-1 text-xs text-muted-foreground">Proof is only evidence. Compare it with your bank or UPI app before verifying.</p> : null}

                  <div className="mt-3 flex flex-wrap items-start gap-2">
                    {canAct ? (
                      <ConfirmSubmit action={verifyPaymentAction} fields={{ event_id: id, payment_id: p.id }} label={p.status === "awaiting_verification" ? "Verify as paid" : "Mark paid manually"} title="Confirm payment as paid?" description={`Confirm ${formatMoney(p.amount, p.currency)} was received. This records a ${e.payment_method === "manual" ? "manual verification" : "manual exception"}; it does not contact the payment provider.`} confirmLabel="Confirm as paid" />
                    ) : null}
                    {["pending", "awaiting_verification"].includes(p.status) ? (
                      <details className="rounded-xl border border-border px-3 py-1.5">
                        <summary className="cursor-pointer text-[13px] font-semibold">Reject…</summary>
                        <form action={rejectPaymentAction} className="mt-2 flex gap-2">
                          <input type="hidden" name="event_id" value={id} /><input type="hidden" name="payment_id" value={p.id} />
                          <Input name="reason" required minLength={3} maxLength={200} placeholder="Reason, e.g. amount not received" aria-label="Rejection reason" className="min-h-9" />
                          <SubmitButton size="sm" variant="danger">Reject</SubmitButton>
                        </form>
                      </details>
                    ) : null}
                    {p.status === "paid" ? (
                      <ConfirmSubmit action={refundPaymentAction} fields={{ event_id: id, payment_id: p.id }} label="Record completed refund" title="Record a completed refund?" description={`Only continue after ${formatMoney(p.amount, p.currency)} has actually been returned through your bank or payment provider. This app records the completed refund; it does not send money.`} confirmLabel="Record refund" variant="outline" />
                    ) : null}
                    {["pending", "rejected"].includes(p.status) && r.profiles?.phone ? (
                      <a className={buttonVariants({ variant: "soft", size: "sm" })} target="_blank" rel="noopener noreferrer" href={waLink(paymentReminderMessage(e, r.profiles.full_name.split(" ")[0], `${appUrl()}/pay/${p.id}`, tz), r.profiles.phone)}><MessageCircle /> Remind</a>
                    ) : null}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
