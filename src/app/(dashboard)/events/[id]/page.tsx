import type { Metadata } from "next";
import Link from "next/link";
import { MapPin, MessageCircle, Pencil, Copy as CopyIcon } from "lucide-react";
import { requireOrgContext } from "@/lib/auth";
import { listEventLogs, myPaymentForEvent } from "@/lib/db/queries";
import { getEvent, getEventSummary } from "@/features/events/queries";
import { deleteDraftEventAction, duplicateEventAction, joinEventAction, leaveEventAction, setEventStatusAction } from "@/features/events/actions";
import { Flash, Stat } from "@/components/shared/common";
import { PaymentStatusBadge } from "@/components/shared/badges";
import { SubmitButton } from "@/components/shared/submit-button";
import { CopyButton } from "@/components/shared/copy-button";
import { ConfirmSubmit } from "@/components/shared/confirm-submit";
import { EventLifecycle } from "@/components/shared/event-lifecycle";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { appUrl } from "@/lib/env";
import { dishPhotoUrl } from "@/lib/media";
import { cancellationMessage, inviteMessage, summaryMessage, waLink } from "@/lib/whatsapp/links";
import { formatCurrencyTotals, formatDateTime, formatMoney, timeAgo } from "@/lib/utils/format";
import type { EventStatus } from "@/types";

export const metadata: Metadata = { title: "Event details" };

const NEXT: Partial<Record<EventStatus, { to: EventStatus; label: string; variant?: "default" | "outline" }[]>> = {
  draft: [{ to: "open_for_joining", label: "Publish and open joining" }, { to: "published", label: "Publish only", variant: "outline" }],
  published: [{ to: "open_for_joining", label: "Open for joining" }, { to: "draft", label: "Back to draft", variant: "outline" }],
  open_for_joining: [{ to: "collection_closed", label: "Close collection" }, { to: "collection_closing", label: "Mark as closing soon", variant: "outline" }],
  collection_closing: [{ to: "collection_closed", label: "Close collection" }, { to: "open_for_joining", label: "Keep open", variant: "outline" }],
  collection_closed: [{ to: "preparation_started", label: "Start preparation" }, { to: "open_for_joining", label: "Reopen joining", variant: "outline" }],
  preparation_started: [{ to: "snacks_ready", label: "Snacks are ready" }],
  snacks_ready: [{ to: "completed", label: "Mark completed" }],
  cancelled: [{ to: "draft", label: "Reopen as draft" }],
};

const ACTION_LABEL: Record<string, string> = {
  "participant.joined": "A participant joined", "participant.left": "A participant left", "participant.removed": "A participant was removed",
  "payment.submitted": "Payment submitted", "payment.verified": "Payment verified", "payment.rejected": "Payment rejected", "payment.refunded": "Payment refunded",
  "payment.duplicate_attempt": "Duplicate transaction reference blocked", "payment.verified_by_provider": "Payment verified by provider", "event.prep_stage": "Preparation stage updated",
};

export default async function EventOverview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const { error } = await searchParams;
  const { user, active, isManager } = await requireOrgContext();
  const e = await getEvent(id);
  const tz = active.organizations.timezone;
  const link = `${appUrl()}/e/${e.share_token}`;
  const photo = await dishPhotoUrl(e.dish_photo_path, e.org_id);

  const [{ summary }, myPay, hist] = await Promise.all([
    isManager ? getEventSummary(e) : Promise.resolve({ summary: null }),
    myPaymentForEvent(user.id, id),
    isManager ? listEventLogs(id, 60) : Promise.resolve([]),
  ]);
  const joined = Boolean(myPay?.joined);
  const canJoin = e.status === "open_for_joining" && new Date(e.collection_deadline) > new Date();
  const steps = NEXT[e.status] ?? [];
  const cancellable = !["draft", "completed", "cancelled"].includes(e.status);

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <div className="flex min-w-0 flex-col gap-5">
        <Flash error={error} />
        <Card className="overflow-hidden">
          {photo ? <img src={photo} alt={e.dish_name} className="h-44 w-full object-cover sm:h-56" /> : null}
          <CardContent className="space-y-3">
            <p className="font-heading text-3xl font-extrabold">{formatMoney(e.contribution_amount, e.currency)} <span className="text-base font-semibold text-muted-foreground">per person</span></p>
            {e.dish_description ? <p className="text-sm">{e.dish_description}</p> : null}
            <ul className="space-y-1 text-sm text-muted-foreground">
              <li className="flex items-center gap-2"><MapPin className="size-4" aria-hidden /> {e.location}</li>
              <li>Pay by {formatDateTime(e.collection_deadline, tz)} · serving {formatDateTime(e.serving_time, tz)}</li>
              {e.max_participants ? <li>Limited to {e.max_participants} people</li> : null}
            </ul>
            {e.description ? <p className="text-sm">{e.description}</p> : null}
            {e.special_instructions ? <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm"><strong>Note: </strong>{e.special_instructions}</p> : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Your participation</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {joined && myPay ? (
              <>
                <div className="flex items-center gap-2 text-sm">You’re in. Payment: <PaymentStatusBadge status={myPay.status} /></div>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/pay/${myPay.id}`} className={buttonVariants()}>{myPay.status === "pending" || myPay.status === "rejected" ? "Pay now" : "View payment"}</Link>
                  {["open_for_joining", "collection_closing"].includes(e.status) && myPay.status !== "paid" && myPay.status !== "awaiting_verification" ? (
                    <ConfirmSubmit action={leaveEventAction} fields={{ event_id: e.id }} label="Leave event" title="Leave this snack event?" description="Your pending payment will be expired. You can rejoin while collection is open." confirmLabel="Leave event" variant="outline" />
                  ) : null}
                </div>
              </>
            ) : canJoin ? (
              <form action={joinEventAction}><input type="hidden" name="event_id" value={e.id} /><SubmitButton size="lg" pendingText="Joining…">Join and pay {formatMoney(e.contribution_amount, e.currency)}</SubmitButton></form>
            ) : (
              <p className="text-sm text-muted-foreground">{e.status === "cancelled" ? "This event was cancelled." : "This event isn’t open for joining."}</p>
            )}
          </CardContent>
        </Card>

        {isManager && summary ? (
          <section aria-label="Event summary" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Joined" value={summary.joined} />
            <Stat label="Confirmed payments" value={summary.paid} tone="success" />
            <Stat label="Pending" value={summary.pending + summary.awaiting} tone="warning" hint={summary.awaiting ? `${summary.awaiting} awaiting verification` : undefined} />
            <Stat label="Confirmed collection" value={formatCurrencyTotals(summary.confirmedByCurrency)} hint={`${formatMoney(summary.expected, e.currency)} expected`} />
          </section>
        ) : null}

        {isManager && hist.length ? (
          <Card>
            <CardHeader><CardTitle>Event history</CardTitle></CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm">
                {hist.map((h, i) => (
                  <li key={i} className="flex justify-between gap-3"><span>{ACTION_LABEL[h.action] ?? h.action.replace(/^event\.status\./, "Status: ").replaceAll("_", " ")}</span><span className="shrink-0 text-muted-foreground">{timeAgo(h.created_at)}</span></li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ) : null}
      </div>

      {isManager ? (
        <aside className="flex flex-col gap-5">
          <Card>
            <CardHeader><CardTitle>Lifecycle</CardTitle></CardHeader>
            <CardContent className="flex flex-col gap-2">
              {steps.map((s) => {
                const confirmations: Partial<Record<EventStatus, [string, string]>> = {
                  open_for_joining: ["Open joining?", "Members will be able to join and receive an event notification."],
                  published: ["Publish this event?", "Members will be notified that this snack event is on the menu."],
                  collection_closed: ["Close payment collection?", "New joining will stop and unpaid requests will expire."],
                  preparation_started: ["Start preparation?", "This advances the event into preparation."],
                  snacks_ready: ["Mark snacks ready?", "Participants with confirmed payments will be notified."],
                  completed: ["Complete this event?", "This marks distribution as finished."],
                };
                const confirmation = confirmations[s.to];
                return confirmation ? <ConfirmSubmit key={s.to} action={setEventStatusAction} fields={{ event_id: e.id, status: s.to }} label={s.label} title={confirmation[0]} description={confirmation[1]} confirmLabel={s.label} variant={s.variant ?? "default"} className="w-full" /> : (
                  <form key={s.to} action={setEventStatusAction}>
                    <input type="hidden" name="event_id" value={e.id} /><input type="hidden" name="status" value={s.to} />
                    <SubmitButton variant={s.variant ?? "default"} className="w-full">{s.label}</SubmitButton>
                  </form>
                );
              })}
              {e.status !== "completed" ? <Link href={`/events/${e.id}/edit`} className={buttonVariants({ variant: "outline" })}><Pencil /> Edit event</Link> : null}
              <form action={duplicateEventAction}><input type="hidden" name="event_id" value={e.id} /><SubmitButton variant="outline" className="w-full"><CopyIcon /> Duplicate as new draft</SubmitButton></form>
              {cancellable ? (
                <details className="rounded-xl border border-danger/30 p-3">
                  <summary className="cursor-pointer text-sm font-semibold text-danger">Cancel event…</summary>
                  <p className="mt-2 text-xs text-muted-foreground">Everyone who joined is notified. Refunds are arranged directly and recorded under Payments.</p>
                  <ConfirmSubmit action={setEventStatusAction} fields={{ event_id: e.id, status: "cancelled" }} label="Cancel this event" title="Cancel this snack event?" description="Participants will be notified. Complete any refunds through your bank or payment provider, then record them separately." confirmLabel="Cancel event" variant="danger" className="mt-2 w-full" />
                </details>
              ) : null}
              {e.status === "draft" ? (
                <ConfirmSubmit action={deleteDraftEventAction} fields={{ event_id: e.id }} label="Delete draft" title="Delete this draft?" description="This permanently removes the draft event." confirmLabel="Delete draft" variant="danger" className="w-full" />
              ) : null}
            </CardContent>
          </Card>

          <EventLifecycle event={e} logs={hist} timezone={tz} />

          {e.status !== "draft" ? (
            <Card>
              <CardHeader><CardTitle>Share on WhatsApp</CardTitle></CardHeader>
              <CardContent className="flex flex-col gap-2">
                <p className="break-all rounded-lg bg-muted p-2 text-xs">{link}</p>
                <CopyButton value={link} />
                <a className={buttonVariants({ variant: "soft" })} href={waLink(inviteMessage(e, link, tz))} target="_blank" rel="noopener noreferrer"><MessageCircle /> Share invitation</a>
                {summary ? <a className={buttonVariants({ variant: "outline" })} href={waLink(summaryMessage(e, summary.paid, summary.joined, summary.confirmedByCurrency))} target="_blank" rel="noopener noreferrer">Share summary</a> : null}
                {e.status === "cancelled" ? <a className={buttonVariants({ variant: "outline" })} href={waLink(cancellationMessage(e))} target="_blank" rel="noopener noreferrer">Share cancellation</a> : null}
                <p className="text-xs text-muted-foreground">This opens WhatsApp with the message ready. You still tap Send.</p>
              </CardContent>
            </Card>
          ) : null}
        </aside>
      ) : null}
    </div>
  );
}
