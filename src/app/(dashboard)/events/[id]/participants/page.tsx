import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Download, MessageCircle, QrCode, UserPlus } from "lucide-react";
import { requireManager } from "@/lib/auth";
import { listMembers } from "@/lib/db/queries";
import { getEvent, getEventSummary } from "@/features/events/queries";
import {
  bulkParticipantAction,
  checkInByCodeAction,
  expireWaitlistAction,
  markAttendanceAction,
  promoteWaitlistAction,
  registerMembersAction,
} from "@/features/events/actions";
import { Flash, Stat, EmptyState } from "@/components/shared/common";
import { PaymentStatusBadge } from "@/components/shared/badges";
import { RealtimeRefresh } from "@/components/shared/realtime-refresh";
import { SubmitButton } from "@/components/shared/submit-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Button, buttonVariants } from "@/components/ui/button";
import { appUrl } from "@/lib/env";
import { paymentReminderMessage, waLink } from "@/lib/whatsapp/links";
import { formatDateTime } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Participants" };

const DIET_LABEL: Record<string, string> = {
  vegetarian: "Veg",
  non_vegetarian: "Non-Veg",
  vegan: "Vegan",
  other: "Other diet",
};

export default async function ParticipantsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string; status?: string; pay?: string; att?: string; sort?: string; error?: string; checked_in?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { active } = await requireManager();
  const e = await getEvent(id);
  const [{ rows, summary }, orgMembers] = await Promise.all([getEventSummary(e), listMembers(active.org_id)]);
  const tz = active.organizations.timezone;

  const q = (sp.q ?? "").trim().toLowerCase();
  const status = sp.status ?? "all";
  const pay = sp.pay ?? "all";
  const att = sp.att ?? "all";
  const sort = sp.sort ?? "joined";

  const list = rows
    .filter((r) => (status === "all" ? r.status !== "cancelled" : r.status === status))
    .filter((r) =>
      !q ||
      `${r.profiles?.full_name} ${r.profiles?.email} ${r.profiles?.phone ?? ""} ${r.profiles?.employee_id ?? ""} ${r.profiles?.department ?? ""}`
        .toLowerCase()
        .includes(q),
    )
    .filter((r) =>
      pay === "all" ||
      (pay === "pending"
        ? !r.payment || ["pending", "rejected", "expired", "failed"].includes(r.payment.status)
        : r.payment?.status === pay),
    )
    .filter((r) => att === "all" || (r.attendance_status ?? "not_checked_in") === att)
    .sort((a, b) =>
      sort === "name"
        ? (a.profiles?.full_name ?? "").localeCompare(b.profiles?.full_name ?? "")
        : sort === "payment"
          ? (a.payment?.status ?? "").localeCompare(b.payment?.status ?? "")
          : a.joined_at.localeCompare(b.joined_at),
    );

  const registeredUids = new Set(rows.filter((r) => r.status !== "cancelled").map((r) => r.user_id));
  const unregisteredMembers = orgMembers.filter((m) => !registeredUids.has(m.user_id));

  return (
    <div className="flex flex-col gap-5">
      <RealtimeRefresh collection="participants" where={[["org_id", e.org_id], ["event_id", id]]} />
      <Flash error={sp.error} message={sp.checked_in ? "Participant checked in." : undefined} />

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label="Joined" value={summary.joined} hint={e.max_participants ? `of ${e.max_participants} spots` : undefined} />
        <Stat label="Waitlisted" value={summary.waitlisted} tone={summary.waitlisted ? "warning" : undefined} />
        <Stat label="Pending approval" value={summary.pendingApproval} tone={summary.pendingApproval ? "warning" : undefined} />
        <Stat label="Paid" value={summary.paid} tone="success" />
        <Stat label="Checked in" value={summary.checkedIn} hint={`${summary.distributed} distributed`} />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2 text-base"><QrCode className="size-4" /> Quick QR / Reference Check-in</CardTitle></CardHeader>
          <CardContent>
            <form action={checkInByCodeAction} className="flex gap-2">
              <input type="hidden" name="event_id" value={id} />
              <Input name="code" required placeholder="Scan or enter payment ref (e.g. OSC-2026-001-ARUN)" aria-label="Check-in reference code" />
              <SubmitButton>Check in</SubmitButton>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2 text-base"><UserPlus className="size-4" /> Register Employees on Behalf</CardTitle></CardHeader>
          <CardContent>
            {unregisteredMembers.length === 0 ? (
              <p className="text-sm text-muted-foreground">All organization members are already registered.</p>
            ) : (
              <form action={registerMembersAction} className="space-y-2">
                <input type="hidden" name="event_id" value={id} />
                <div className="max-h-28 overflow-y-auto rounded-xl border border-border p-2 text-sm">
                  {unregisteredMembers.map((m) => (
                    <label key={m.user_id} className="flex items-center gap-2 py-1">
                      <input type="checkbox" name="user_id" value={m.user_id} className="size-4 accent-[rgb(var(--primary))]" />
                      <span className="truncate">{m.profile?.full_name || m.profile?.email}</span>
                    </label>
                  ))}
                </div>
                <SubmitButton size="sm" variant="outline">Register selected</SubmitButton>
              </form>
            )}
          </CardContent>
        </Card>
      </div>

      {summary.waitlisted > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/40 p-3 text-sm">
          <span className="font-semibold">{summary.waitlisted} on waitlist</span>
          <form action={promoteWaitlistAction}>
            <input type="hidden" name="event_id" value={id} />
            <SubmitButton size="sm" variant="outline">Promote next waitlisted</SubmitButton>
          </form>
          <form action={expireWaitlistAction}>
            <input type="hidden" name="event_id" value={id} />
            <SubmitButton size="sm" variant="ghost">Expire overdue offers</SubmitButton>
          </form>
        </div>
      ) : null}

      <form method="get" className="grid gap-2 sm:grid-cols-[1fr_140px_140px_140px_130px_auto]" role="search" aria-label="Filter participants">
        <Input name="q" defaultValue={sp.q} placeholder="Search name, ID, dept, email" aria-label="Search participants" />
        <Select name="status" defaultValue={status} aria-label="Registration status">
          <option value="all">Active (All)</option>
          <option value="joined">Joined</option>
          <option value="waitlisted">Waitlisted</option>
          <option value="pending_approval">Pending approval</option>
          <option value="cancelled">Cancelled</option>
        </Select>
        <Select name="pay" defaultValue={pay} aria-label="Payment">
          <option value="all">Any payment</option>
          <option value="paid">Paid</option>
          <option value="awaiting_verification">Awaiting</option>
          <option value="pending">Not paid</option>
        </Select>
        <Select name="att" defaultValue={att} aria-label="Attendance">
          <option value="all">Any attendance</option>
          <option value="checked_in">Checked in</option>
          <option value="not_checked_in">Not checked in</option>
          <option value="absent">Absent</option>
        </Select>
        <Select name="sort" defaultValue={sort} aria-label="Sort by">
          <option value="joined">Joined time</option>
          <option value="name">Name</option>
          <option value="payment">Payment</option>
        </Select>
        <Button type="submit" variant="outline">Apply</Button>
      </form>

      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{list.length} shown</p>
        <a href={`/api/events/${id}/export`} className={buttonVariants({ variant: "outline", size: "sm" })}>
          <Download /> Export CSV
        </a>
      </div>

      {list.length === 0 ? (
        <EmptyState title="No participants match" body="Try clearing the filters, or share the invitation link from the Overview tab." />
      ) : (
        <>
          <Card className="divide-y divide-border">
            {list.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap">
                <input
                  type="checkbox"
                  form="bulk-participants-form"
                  name="participant_id"
                  value={r.id}
                  aria-label={`Select ${r.profiles?.full_name}`}
                  disabled={r.status === "cancelled"}
                  className="size-4 accent-[rgb(var(--primary))]"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-semibold">{r.profiles?.full_name || "Unnamed"}</p>
                    {r.profiles?.employee_id ? <Badge tone="neutral">{r.profiles.employee_id}</Badge> : null}
                    {r.profiles?.department ? <Badge tone="neutral">{r.profiles.department}</Badge> : null}
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {r.profiles?.email}{r.profiles?.phone ? ` · ${r.profiles.phone}` : ""} · Joined {formatDateTime(r.joined_at, tz)}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                    {r.dietary_preference ? <Badge tone="brand">{DIET_LABEL[r.dietary_preference] ?? r.dietary_preference}</Badge> : null}
                    {r.allergies ? <Badge tone="danger">Allergy: {r.allergies}</Badge> : null}
                    {r.attendance_status === "checked_in" ? (
                      <Badge tone="success">
                        <CheckCircle2 className="mr-1 inline size-3" /> Checked in {r.checked_in_at ? formatDateTime(r.checked_in_at, tz) : ""}
                      </Badge>
                    ) : r.attendance_status === "absent" ? (
                      <Badge tone="danger">Absent</Badge>
                    ) : null}
                    {r.distribution_status === "distributed" ? <Badge tone="success">Served</Badge> : r.distribution_status === "uncollected" ? <Badge tone="warning">Uncollected</Badge> : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {r.status === "cancelled" ? (
                    <Badge>Cancelled</Badge>
                  ) : r.status === "waitlisted" ? (
                    <Badge tone="warning">Waitlist #{r.waitlist_position ?? "—"}</Badge>
                  ) : r.status === "pending_approval" ? (
                    <Badge tone="warning">Pending approval</Badge>
                  ) : r.payment ? (
                    <PaymentStatusBadge status={r.payment.status} />
                  ) : null}

                  {r.status === "joined" && r.attendance_status !== "checked_in" ? (
                    <form action={markAttendanceAction}>
                      <input type="hidden" name="event_id" value={id} />
                      <input type="hidden" name="participant_id" value={r.id} />
                      <input type="hidden" name="status" value="checked_in" />
                      <SubmitButton size="sm" variant="outline">Check in</SubmitButton>
                    </form>
                  ) : r.status === "joined" && r.attendance_status === "checked_in" ? (
                    <details className="rounded-xl border border-border px-2.5 py-1 text-xs">
                      <summary className="cursor-pointer font-semibold">Correct…</summary>
                      <form action={markAttendanceAction} className="mt-1.5 flex flex-wrap gap-1.5">
                        <input type="hidden" name="event_id" value={id} />
                        <input type="hidden" name="participant_id" value={r.id} />
                        <input type="hidden" name="correction" value="true" />
                        <Select name="status" defaultValue="absent" className="min-h-8 w-28 text-xs" aria-label="Corrected attendance">
                          <option value="absent">Absent</option>
                          <option value="not_checked_in">Reset</option>
                        </Select>
                        <Input name="note" placeholder="Note" className="min-h-8 w-28 text-xs" aria-label="Correction note" />
                        <SubmitButton size="sm" variant="outline">Save</SubmitButton>
                      </form>
                    </details>
                  ) : null}

                  {r.status === "joined" && r.payment && ["pending", "rejected"].includes(r.payment.status) && r.profiles?.phone ? (
                    <a
                      aria-label={`Remind ${r.profiles.full_name} on WhatsApp`}
                      className={buttonVariants({ variant: "soft", size: "icon" })}
                      target="_blank"
                      rel="noopener noreferrer"
                      href={waLink(paymentReminderMessage(e, r.profiles.full_name.split(" ")[0], `${appUrl()}/pay/${r.payment.id}`, tz), r.profiles.phone)}
                    >
                      <MessageCircle />
                    </a>
                  ) : null}
                </div>
              </div>
            ))}
          </Card>

          <form id="bulk-participants-form" action={bulkParticipantAction} className="mt-3 flex flex-wrap items-center gap-2">
            <input type="hidden" name="event_id" value={id} />
            <Select name="bulk_op" defaultValue="checkin" aria-label="Bulk action" className="w-48">
              <option value="checkin">Mark checked in</option>
              <option value="absent">Mark absent</option>
              <option value="approve">Approve registrations</option>
              <option value="remove">Cancel / Remove selected</option>
            </Select>
            <SubmitButton variant="outline" size="sm">Apply to selected</SubmitButton>
            <p className="text-xs text-muted-foreground">
              Paid participants must be refunded before removal.{" "}
              <Link href={`/events/${id}/payments`} className="font-semibold text-primary">Open payments</Link>
            </p>
          </form>
        </>
      )}
    </div>
  );
}
