import type { Metadata } from "next";
import { CheckCircle2, MessageCircle } from "lucide-react";
import { requireManager } from "@/lib/auth";
import { getEvent, getEventSummary } from "@/features/events/queries";
import { bulkMarkUncollectedAction, markDistributionAction, setEventStatusAction } from "@/features/events/actions";
import { EmptyState, Flash, Stat } from "@/components/shared/common";
import { Badge } from "@/components/ui/badge";
import { SubmitButton } from "@/components/shared/submit-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { snackReadyMessage, waLink } from "@/lib/whatsapp/links";
import { formatDateTime, formatTime } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Distribution" };

export default async function DistributionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const { active } = await requireManager();
  const e = await getEvent(id);
  const tz = active.organizations.timezone;
  const { rows, summary } = await getEventSummary(e);
  const confirmed = rows.filter((r) => r.status === "joined" && r.payment?.status === "paid");
  const specialCount = confirmed.filter((r) => r.dietary_preference || r.allergies).length;

  return (
    <div className="flex flex-col gap-5">
      <Flash error={error} />
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Confirmed portions" value={summary.paid} tone="success" />
        <Stat label="Distributed" value={summary.distributed} tone={summary.distributed > 0 ? "success" : undefined} />
        <Stat label="Uncollected" value={summary.uncollected} tone={summary.uncollected ? "warning" : undefined} />
        <Stat label="Special dietary / allergies" value={specialCount} hint={`Serving ${formatTime(e.serving_time, tz)}`} />
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {e.status === "snacks_ready" ? (
          <form action={setEventStatusAction}>
            <input type="hidden" name="event_id" value={id} />
            <input type="hidden" name="status" value="distribution_completed" />
            <SubmitButton>Complete distribution</SubmitButton>
          </form>
        ) : <span />}
        <form action={bulkMarkUncollectedAction}>
          <input type="hidden" name="event_id" value={id} />
          <SubmitButton variant="outline" size="sm">Mark remaining as uncollected</SubmitButton>
        </form>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Distribution list ({confirmed.length} confirmed)</CardTitle>
        </CardHeader>
        <CardContent>
          {confirmed.length === 0 ? (
            <EmptyState title="No confirmed recipients yet" body="Confirmed participants appear here once their payments are verified (or immediately for free events)." />
          ) : (
            <ul className="divide-y divide-border">
              {confirmed.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div className="flex items-start gap-2 min-w-0">
                    <CheckCircle2 className={`mt-0.5 size-4 shrink-0 ${r.distribution_status === "distributed" ? "text-success" : "text-muted-foreground"}`} aria-hidden />
                    <div className="min-w-0">
                      <p className="truncate font-semibold">
                        {r.profiles?.full_name || "Participant"} <span className="text-xs font-normal text-muted-foreground">({r.allocated_portions ?? 1} portion)</span>
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {r.payment?.reference}
                        {r.distributed_at ? ` · served ${formatDateTime(r.distributed_at, tz)}` : ""}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {r.dietary_preference ? <Badge tone="brand">{r.dietary_preference.replace("_", "-")}</Badge> : null}
                        {r.allergies ? <Badge tone="danger">Allergy: {r.allergies}</Badge> : null}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {r.distribution_status === "distributed" ? (
                      <Badge tone="success">Distributed</Badge>
                    ) : (
                      <form action={markDistributionAction}>
                        <input type="hidden" name="event_id" value={id} />
                        <input type="hidden" name="participant_id" value={r.id} />
                        <input type="hidden" name="status" value="distributed" />
                        <SubmitButton size="sm">Mark distributed</SubmitButton>
                      </form>
                    )}
                    {r.distribution_status !== "uncollected" && r.distribution_status !== "distributed" ? (
                      <form action={markDistributionAction}>
                        <input type="hidden" name="event_id" value={id} />
                        <input type="hidden" name="participant_id" value={r.id} />
                        <input type="hidden" name="status" value="uncollected" />
                        <SubmitButton size="sm" variant="outline">Uncollected</SubmitButton>
                      </form>
                    ) : null}
                    {r.profiles?.phone ? (
                      <a
                        href={waLink(snackReadyMessage(e, tz), r.profiles.phone)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={buttonVariants({ variant: "soft", size: "icon" })}
                        aria-label={`Notify ${r.profiles.full_name} on WhatsApp`}
                      >
                        <MessageCircle className="size-4" />
                      </a>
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
