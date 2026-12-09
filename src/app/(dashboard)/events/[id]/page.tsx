import type { Metadata } from "next";
import Link from "next/link";
import { Archive, BookmarkPlus, Copy as CopyIcon, MapPin, MessageCircle, Pencil } from "lucide-react";
import { requireOrgContext } from "@/lib/auth";
import { listEventLogs, myPaymentForEvent } from "@/lib/db/queries";
import { getEvent, getEventSummary } from "@/features/events/queries";
import {
  archiveEventAction,
  cancelEventAction,
  deleteDraftEventAction,
  duplicateEventAction,
  joinEventAction,
  leaveEventAction,
  saveTemplateAction,
  setEventStatusAction,
} from "@/features/events/actions";
import { getAvailableTransitions } from "@/lib/events/lifecycle";
import { Flash, Stat } from "@/components/shared/common";
import { PaymentStatusBadge } from "@/components/shared/badges";
import { SubmitButton } from "@/components/shared/submit-button";
import { CopyButton } from "@/components/shared/copy-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { appUrl } from "@/lib/env";
import { dishPhotoUrl } from "@/lib/media";
import { cancellationMessage, inviteMessage, summaryMessage, waLink } from "@/lib/whatsapp/links";
import { formatDateTime, formatMoney, timeAgo } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Event details" };

const ACTION_LABEL: Record<string, string> = {
  "participant.joined": "A participant joined",
  "participant.waitlisted": "A participant joined the waitlist",
  "participant.left": "A participant left",
  "participant.removed": "A participant was removed",
  "payment.submitted": "Payment submitted",
  "payment.verified": "Payment verified",
  "payment.rejected": "Payment rejected",
  "payment.refunded": "Payment refunded",
  "payment.duplicate_attempt": "Duplicate transaction reference blocked",
  "payment.verified_by_provider": "Payment verified by provider",
  "event.prep_stage": "Preparation stage updated",
  "event.created": "Event created",
  "event.updated": "Event details updated",
  "event.archived": "Event archived",
  "event.unarchived": "Event unarchived",
};

export default async function EventOverview({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved_template?: string; waitlisted?: string; pending_approval?: string }>;
}) {
  const { id } = await params;
  const { error, saved_template, waitlisted, pending_approval } = await searchParams;
  const { user, active, isManager, profile } = await requireOrgContext();
  const e = await getEvent(id);
  const tz = active.organizations.timezone;
  const link = `${appUrl()}/e/${e.share_token}`;
  const photo = await dishPhotoUrl(e.dish_photo_path);

  const [{ summary }, myPay, hist] = await Promise.all([
    isManager ? getEventSummary(e) : Promise.resolve({ summary: null }),
    myPaymentForEvent(user.id, id),
    isManager ? listEventLogs(id, 10) : Promise.resolve([]),
  ]);
  const joined = Boolean(myPay?.joined);
  const canJoin = e.status === "open_for_joining" && new Date(e.collection_deadline) > new Date();
  const actorRole = profile.is_super_admin ? "super" : active.role;
  const steps = getAvailableTransitions(e, actorRole);
  const cancellable = !["draft", "completed", "closed", "cancelled"].includes(e.status);
  const archivable = ["completed", "closed", "cancelled"].includes(e.status);
  const isFree = Boolean(e.is_free || Number(e.contribution_amount) === 0);

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <div className="flex min-w-0 flex-col gap-5">
        <Flash
          error={error}
          message={
            saved_template
              ? "Template saved."
              : pending_approval
                ? "Registration submitted and awaiting organizer approval."
                : waitlisted
                  ? "Added to the waitlist."
                  : undefined
          }
        />
        <Card className="overflow-hidden">
          {photo ? <img src={photo} alt={e.dish_name} className="h-44 w-full object-cover sm:h-56" /> : null}
          <CardContent className="space-y-3 pt-5">
            <p className="font-heading text-3xl font-extrabold">
              {isFree ? "Free event" : formatMoney(e.contribution_amount, e.currency)}{" "}
              {!isFree ? <span className="text-base font-semibold text-muted-foreground">per person</span> : null}
            </p>
            {e.dish_description ? <p className="text-sm">{e.dish_description}</p> : null}
            <ul className="space-y-1 text-sm text-muted-foreground">
              <li className="flex items-center gap-2"><MapPin className="size-4" aria-hidden /> {e.location}</li>
              <li>Register by {formatDateTime(e.collection_deadline, tz)} · serving {formatDateTime(e.serving_time, tz)}</li>
              {e.max_participants ? <li>Limited to {e.max_participants} people{e.waitlist_enabled ? " (waitlist enabled)" : ""}</li> : null}
              {e.participation_scope && e.participation_scope !== "organization" ? (
                <li className="capitalize">Scope: {e.participation_scope}</li>
              ) : null}
            </ul>
            {e.description ? <p className="text-sm">{e.description}</p> : null}
            {e.special_instructions ? (
              <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm"><strong>Note: </strong>{e.special_instructions}</p>
            ) : null}
            {e.status === "cancelled" && e.cancellation_reason ? (
              <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger"><strong>Cancellation reason: </strong>{e.cancellation_reason}</p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Your participation</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {joined && myPay ? (
              <>
                <div className="flex items-center gap-2 text-sm">You’re in. Payment: <PaymentStatusBadge status={myPay.status} /></div>
                <div className="flex flex-wrap gap-2">
                  {!isFree ? (
                    <Link href={`/pay/${myPay.id}`} className={buttonVariants()}>
                      {myPay.status === "pending" || myPay.status === "rejected" ? "Pay now" : "View payment"}
                    </Link>
                  ) : null}
                  {["open_for_joining", "collection_closing"].includes(e.status) && (isFree || (myPay.status !== "paid" && myPay.status !== "awaiting_verification")) ? (
                    <form action={leaveEventAction}>
                      <input type="hidden" name="event_id" value={e.id} />
                      <SubmitButton variant="outline">Leave event</SubmitButton>
                    </form>
                  ) : null}
                </div>
              </>
            ) : canJoin ? (
              <form action={joinEventAction} className="space-y-3">
                <input type="hidden" name="event_id" value={e.id} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-semibold text-muted-foreground">
                    Dietary preference (optional)
                    <select name="dietary_preference" defaultValue="" className="mt-1 block min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm font-normal text-foreground">
                      <option value="">No preference</option>
                      <option value="vegetarian">Vegetarian</option>
                      <option value="non_vegetarian">Non-vegetarian</option>
                      <option value="vegan">Vegan</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Medical food allergies (optional, restricted to organizers)
                    <Input name="allergies" maxLength={200} placeholder="e.g. Peanuts, shellfish" className="mt-1 min-h-10 font-normal" />
                  </label>
                </div>
                <SubmitButton size="lg" pendingText="Joining…">
                  {isFree ? "Join free event" : `Join and pay ${formatMoney(e.contribution_amount, e.currency)}`}
                </SubmitButton>
              </form>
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
            <Stat label="Confirmed collection" value={formatMoney(summary.confirmed, e.currency)} hint={`${formatMoney(summary.expected, e.currency)} expected`} />
          </section>
        ) : null}

        {isManager && hist.length ? (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Recent activity</CardTitle>
              <Link href={`/events/${e.id}/activity`} className="text-xs font-semibold text-primary hover:underline">View all</Link>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm">
                {hist.map((h) => (
                  <li key={h.id} className="flex justify-between gap-3">
                    <span>{ACTION_LABEL[h.action] ?? h.action.replace(/^event\.status\./, "Status: ").replaceAll("_", " ")}</span>
                    <span className="shrink-0 text-muted-foreground">{timeAgo(h.created_at)}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ) : null}
      </div>

      {isManager ? (
        <aside className="flex flex-col gap-5">
          <Card>
            <CardHeader><CardTitle>Lifecycle & actions</CardTitle></CardHeader>
            <CardContent className="flex flex-col gap-2">
              {steps.map((s) => (
                <form key={s.to} action={setEventStatusAction}>
                  <input type="hidden" name="event_id" value={e.id} />
                  <input type="hidden" name="status" value={s.to} />
                  <SubmitButton variant={s.variant ?? "default"} className="w-full">{s.label}</SubmitButton>
                </form>
              ))}
              {!["completed", "closed"].includes(e.status) ? (
                <Link href={`/events/${e.id}/edit`} className={buttonVariants({ variant: "outline" })}>
                  <Pencil className="size-4" /> Edit event
                </Link>
              ) : null}
              <form action={duplicateEventAction}>
                <input type="hidden" name="event_id" value={e.id} />
                <SubmitButton variant="outline" className="w-full"><CopyIcon className="size-4" /> Duplicate as new draft</SubmitButton>
              </form>

              <details className="rounded-xl border border-border p-3">
                <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                  <BookmarkPlus className="size-4" /> Save as template
                </summary>
                <form action={saveTemplateAction} className="mt-2 flex flex-col gap-2">
                  <input type="hidden" name="event_id" value={e.id} />
                  <Input name="name" required minLength={2} maxLength={80} defaultValue={`${e.dish_name} Template`} aria-label="Template name" />
                  <SubmitButton size="sm" variant="outline">Save template</SubmitButton>
                </form>
              </details>

              {archivable ? (
                <form action={archiveEventAction}>
                  <input type="hidden" name="event_id" value={e.id} />
                  <input type="hidden" name="archived" value={String(!e.is_archived)} />
                  <SubmitButton variant="outline" className="w-full">
                    <Archive className="size-4" /> {e.is_archived ? "Unarchive event" : "Archive event"}
                  </SubmitButton>
                </form>
              ) : null}

              {cancellable ? (
                <details className="rounded-xl border border-danger/30 p-3">
                  <summary className="cursor-pointer text-sm font-semibold text-danger">Cancel event…</summary>
                  <p className="mt-2 text-xs text-muted-foreground">Everyone who joined is notified. Provide a short reason.</p>
                  <form action={cancelEventAction} className="mt-2 flex flex-col gap-2">
                    <input type="hidden" name="event_id" value={e.id} />
                    <Input name="reason" required minLength={3} maxLength={300} placeholder="Reason for cancellation" aria-label="Cancellation reason" />
                    <SubmitButton variant="danger" className="w-full">Cancel this event</SubmitButton>
                  </form>
                </details>
              ) : null}

              {e.status === "draft" ? (
                <form action={deleteDraftEventAction}>
                  <input type="hidden" name="event_id" value={e.id} />
                  <Button type="submit" variant="ghost" className="w-full text-danger">Delete draft</Button>
                </form>
              ) : null}
            </CardContent>
          </Card>

          {!["draft", "pending_approval"].includes(e.status) ? (
            <Card>
              <CardHeader><CardTitle>Share on WhatsApp</CardTitle></CardHeader>
              <CardContent className="flex flex-col gap-2">
                <p className="break-all rounded-lg bg-muted p-2 text-xs">{link}</p>
                <CopyButton value={link} />
                <a className={buttonVariants({ variant: "soft" })} href={waLink(inviteMessage(e, link, tz))} target="_blank" rel="noopener noreferrer">
                  <MessageCircle /> Share invitation
                </a>
                {summary ? (
                  <a className={buttonVariants({ variant: "outline" })} href={waLink(summaryMessage(e, summary.paid, summary.joined, summary.confirmed))} target="_blank" rel="noopener noreferrer">
                    Share summary
                  </a>
                ) : null}
                {e.status === "cancelled" ? (
                  <a className={buttonVariants({ variant: "outline" })} href={waLink(cancellationMessage(e))} target="_blank" rel="noopener noreferrer">
                    Share cancellation
                  </a>
                ) : null}
                <p className="text-xs text-muted-foreground">This opens WhatsApp with the message ready. You still tap Send.</p>
              </CardContent>
            </Card>
          ) : null}
        </aside>
      ) : null}
    </div>
  );
}
