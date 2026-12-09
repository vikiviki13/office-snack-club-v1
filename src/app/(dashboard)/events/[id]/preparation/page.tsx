import type { Metadata } from "next";
import { Check, MessageCircle, Trash2 } from "lucide-react";
import { requireManager } from "@/lib/auth";
import { getEvent, getEventSummary } from "@/features/events/queries";
import { listPrepTasks } from "@/lib/db/queries";
import { setComplimentaryAction, setPrepStageAction } from "@/features/events/actions";
import { deleteTaskAction, toggleTaskAction } from "@/features/expenses/actions";
import { AddTaskForm, PortionCalculator } from "@/features/preparation/forms";
import { Flash, Stat } from "@/components/shared/common";
import { SubmitButton } from "@/components/shared/submit-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatCurrencyTotals, formatTime } from "@/lib/utils/format";
import { snackReadyMessage, waLink } from "@/lib/whatsapp/links";
import { cn } from "@/lib/utils/cn";
import type { PrepStage } from "@/types";

export const metadata: Metadata = { title: "Preparation" };

const STAGES: [PrepStage, string][] = [
  ["awaiting_collection_closure", "Awaiting collection closure"], ["ready_to_prepare", "Ready to prepare"], ["ingredients_purchased", "Ingredients purchased"],
  ["preparation_started", "Preparation started"], ["cooking_completed", "Cooking completed"], ["snacks_ready", "Snacks ready"], ["distribution_completed", "Distribution completed"],
];

export default async function PreparationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; message?: string }> }) {
  const { id } = await params;
  const { error, message } = await searchParams;
  const { active } = await requireManager();
  const e = await getEvent(id);
  const tz = active.organizations.timezone;
  const [{ rows, summary }, tasks] = await Promise.all([getEventSummary(e), listPrepTasks(id)]);
  const idx = STAGES.findIndex(([s]) => s === e.prep_stage);
  const editable = ["collection_closed", "preparation_started", "snacks_ready"].includes(e.status);
  const recipients = rows.filter((r) => r.status === "joined" && r.payment?.status === "paid" && r.profiles?.phone);
  const showReady = ["snacks_ready", "completed"].includes(e.status);

  return (
    <div className="flex flex-col gap-5">
      <Flash error={error} message={message} />
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Confirmed paid" value={summary.paid} tone="success" />
        <Stat label="Complimentary" value={e.complimentary_portions} />
        <Stat label="Total portions" value={summary.portions} hint="Verified payments + complimentary" />
        <Stat label="Collected" value={formatCurrencyTotals(summary.confirmedByCurrency)} />
      </section>

      <Card>
        <CardHeader><CardTitle>Preparation stage</CardTitle></CardHeader>
        <CardContent>
          {!editable && e.status !== "completed" ? <p className="mb-3 rounded-xl bg-muted px-3 py-2 text-sm">Close collection on the Overview tab to unlock preparation. Only verified payments count toward portions.</p> : null}
          <ol className="flex flex-col gap-2">
            {STAGES.map(([stage, label], i) => {
              const done = i < idx; const current = i === idx;
              return (
                <li key={stage} className={cn("flex items-center justify-between gap-3 rounded-xl border px-3 py-2", current ? "border-primary bg-primary-soft" : "border-border")}>
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <span className={cn("flex size-6 items-center justify-center rounded-full text-xs", done ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{done ? <Check className="size-3.5" aria-hidden /> : i + 1}</span>
                    {label}{current ? <span className="text-xs font-medium text-primary">· current</span> : null}
                  </span>
                  {editable && i > 0 && i > idx ? (
                    <form action={setPrepStageAction}><input type="hidden" name="event_id" value={id} /><input type="hidden" name="stage" value={stage} /><SubmitButton size="sm" variant={i === idx + 1 ? "default" : "outline"}>Set</SubmitButton></form>
                  ) : null}
                </li>
              );
            })}
          </ol>
          <p className="mt-3 text-xs text-muted-foreground">Setting “Snacks ready” notifies confirmed participants in the app. Use the WhatsApp list below to message them too.</p>
        </CardContent>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Exceptions and complimentary portions</CardTitle></CardHeader>
          <CardContent>
            <form action={setComplimentaryAction} className="flex items-end gap-2">
              <input type="hidden" name="event_id" value={id} />
              <label className="flex-1 text-sm font-semibold">Free portions (guests, helpers)<Input name="complimentary" type="number" min="0" max="500" defaultValue={e.complimentary_portions} className="mt-1.5 font-normal" /></label>
              <Button type="submit" variant="outline">Save</Button>
            </form>
            <p className="mt-2 text-xs text-muted-foreground">Kept separate from paid portions so the collection numbers stay honest.</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Estimate ingredient quantity</CardTitle></CardHeader>
          <CardContent><PortionCalculator portions={summary.portions} /></CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Checklist</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {tasks.length === 0 ? <p className="text-sm text-muted-foreground">No items yet. Add ingredients to buy and tasks to do.</p> : (
            <ul className="divide-y divide-border">
              {tasks.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-2">
                  <form action={toggleTaskAction}>
                    <input type="hidden" name="event_id" value={id} /><input type="hidden" name="task_id" value={t.id} /><input type="hidden" name="done" value={String(!t.is_done)} />
                    <button aria-label={t.is_done ? `Mark ${t.title} not done` : `Mark ${t.title} done`} aria-pressed={t.is_done} className={cn("flex size-7 items-center justify-center rounded-lg border", t.is_done ? "border-primary bg-primary text-primary-foreground" : "border-border")}>{t.is_done ? <Check className="size-4" aria-hidden /> : null}</button>
                  </form>
                  <span className={cn("min-w-0 flex-1 text-sm", t.is_done && "text-muted-foreground line-through")}>{t.title}{t.quantity ? <span className="text-muted-foreground"> · {t.quantity}</span> : null}<span className="ml-2 text-xs uppercase text-muted-foreground">{t.kind}</span></span>
                  <form action={deleteTaskAction}><input type="hidden" name="event_id" value={id} /><input type="hidden" name="task_id" value={t.id} /><Button type="submit" variant="ghost" size="icon" aria-label={`Delete ${t.title}`}><Trash2 /></Button></form>
                </li>
              ))}
            </ul>
          )}
          <AddTaskForm eventId={id} />
        </CardContent>
      </Card>

      {showReady ? (
        <Card>
          <CardHeader><CardTitle>Tell confirmed participants on WhatsApp</CardTitle></CardHeader>
          <CardContent>
            <p className="mb-3 text-sm text-muted-foreground">Only people with a verified payment and a phone number are listed. Each button opens WhatsApp with the message ready; you tap Send.</p>
            {recipients.length === 0 ? <p className="text-sm">No confirmed participants have a phone number saved.</p> : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {recipients.map((r) => (
                  <li key={r.id}><a className={buttonVariants({ variant: "soft", className: "w-full justify-start" })} target="_blank" rel="noopener noreferrer" href={waLink(snackReadyMessage(e, tz), r.profiles!.phone)}><MessageCircle /> {r.profiles!.full_name}</a></li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-muted-foreground">Serving {formatTime(e.serving_time, tz)} at {e.location}.</p>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
