import type { Metadata } from "next";
import Link from "next/link";
import { Download, MessageCircle } from "lucide-react";
import { requireManager } from "@/lib/auth";
import { getEvent, getEventSummary } from "@/features/events/queries";
import { removeParticipantsAction } from "@/features/events/actions";
import { Flash, Stat, EmptyState } from "@/components/shared/common";
import { PaymentStatusBadge } from "@/components/shared/badges";
import { RealtimeRefresh } from "@/components/shared/realtime-refresh";
import { SubmitButton } from "@/components/shared/submit-button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Button, buttonVariants } from "@/components/ui/button";
import { appUrl } from "@/lib/env";
import { paymentReminderMessage, waLink } from "@/lib/whatsapp/links";
import { formatDateTime } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Participants" };

export default async function ParticipantsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; status?: string; pay?: string; sort?: string; error?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { active } = await requireManager();
  const e = await getEvent(id);
  const { rows, summary } = await getEventSummary(e);
  const tz = active.organizations.timezone;
  const q = (sp.q ?? "").trim().toLowerCase();
  const status = sp.status ?? "joined";
  const pay = sp.pay ?? "all";
  const sort = sp.sort ?? "joined";

  const list = rows
    .filter((r) => (status === "all" ? true : r.status === status))
    .filter((r) => !q || `${r.profiles?.full_name} ${r.profiles?.email} ${r.profiles?.phone ?? ""}`.toLowerCase().includes(q))
    .filter((r) => pay === "all" || (pay === "pending" ? !r.payment || ["pending", "rejected", "expired", "failed"].includes(r.payment.status) : r.payment?.status === pay))
    .sort((a, b) => sort === "name" ? (a.profiles?.full_name ?? "").localeCompare(b.profiles?.full_name ?? "") : sort === "payment" ? (a.payment?.status ?? "").localeCompare(b.payment?.status ?? "") : a.joined_at.localeCompare(b.joined_at));

  return (
    <>
      <RealtimeRefresh collection="participants" where={[["org_id", e.org_id], ["event_id", id]]} />
      <Flash error={sp.error} />
      <section className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Joined" value={summary.joined} hint={e.max_participants ? `of ${e.max_participants} spots` : undefined} />
        <Stat label="Paid" value={summary.paid} tone="success" />
        <Stat label="Awaiting verification" value={summary.awaiting} />
        <Stat label="Not paid" value={summary.pending} tone="warning" />
      </section>

      <form method="get" className="mb-4 grid gap-2 sm:grid-cols-[1fr_150px_150px_150px_auto]" role="search" aria-label="Filter participants">
        <Input name="q" defaultValue={sp.q} placeholder="Search name, email or phone" aria-label="Search participants" />
        <Select name="status" defaultValue={status} aria-label="Participation"><option value="joined">Joined</option><option value="cancelled">Cancelled</option><option value="all">All</option></Select>
        <Select name="pay" defaultValue={pay} aria-label="Payment"><option value="all">Any payment</option><option value="paid">Paid</option><option value="awaiting_verification">Awaiting</option><option value="pending">Not paid</option></Select>
        <Select name="sort" defaultValue={sort} aria-label="Sort by"><option value="joined">Joined time</option><option value="name">Name</option><option value="payment">Payment</option></Select>
        <Button type="submit" variant="outline">Apply</Button>
      </form>

      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{list.length} shown</p>
        <a href={`/api/events/${id}/export`} className={buttonVariants({ variant: "outline", size: "sm" })}><Download /> Export CSV</a>
      </div>

      {list.length === 0 ? <EmptyState title="No participants match" body="Try clearing the filters, or share the invitation link from the Overview tab." /> : (
        <form action={removeParticipantsAction}>
          <input type="hidden" name="event_id" value={id} />
          <Card className="divide-y divide-border">
            {list.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap">
                <input type="checkbox" name="participant_id" value={r.id} aria-label={`Select ${r.profiles?.full_name}`} disabled={r.status === "cancelled" || r.payment?.status === "paid"} className="size-4 accent-[rgb(var(--primary))]" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{r.profiles?.full_name || "Unnamed"}</p>
                  <p className="truncate text-xs text-muted-foreground">{r.profiles?.email}{r.profiles?.phone ? ` · ${r.profiles.phone}` : ""}</p>
                  <p className="text-xs text-muted-foreground">Joined {formatDateTime(r.joined_at, tz)}</p>
                </div>
                <div className="flex items-center gap-2">
                  {r.status === "cancelled" ? <Badge>Cancelled</Badge> : r.payment ? <PaymentStatusBadge status={r.payment.status} /> : null}
                  {r.status === "joined" && r.payment && ["pending", "rejected"].includes(r.payment.status) && r.profiles?.phone ? (
                    <a aria-label={`Remind ${r.profiles.full_name} on WhatsApp`} className={buttonVariants({ variant: "soft", size: "icon" })} target="_blank" rel="noopener noreferrer"
                      href={waLink(paymentReminderMessage(e, r.profiles.full_name.split(" ")[0], `${appUrl()}/pay/${r.payment.id}`, tz), r.profiles.phone)}><MessageCircle /></a>
                  ) : null}
                </div>
              </div>
            ))}
          </Card>
          <div className="mt-3 flex items-center gap-3">
            <SubmitButton variant="danger" size="sm">Remove selected</SubmitButton>
            <p className="text-xs text-muted-foreground">Paid participants must be refunded first. <Link href={`/events/${id}/payments`} className="font-semibold text-primary">Open payments</Link></p>
          </div>
        </form>
      )}
    </>
  );
}
