import type { Metadata } from "next";
import { Check, MessageCircle, Trash2 } from "lucide-react";
import { requireManager } from "@/lib/auth";
import { getEvent, getEventSummary } from "@/features/events/queries";
import { listPrepChecklists, listPrepTasks, listPurchaseItems } from "@/lib/db/queries";
import { setComplimentaryAction, setPrepStageAction } from "@/features/events/actions";
import { deleteTaskAction, toggleTaskAction } from "@/features/expenses/actions";
import {
  addChecklistItemAction,
  seedChecklistsAction,
  toggleChecklistItemAction,
  updatePrepTaskStatusAction,
  updatePurchaseItemAction,
} from "@/features/preparation/actions";
import { AddTaskForm, PortionCalculator } from "@/features/preparation/forms";
import { Flash, Stat } from "@/components/shared/common";
import { Badge } from "@/components/ui/badge";
import { SubmitButton } from "@/components/shared/submit-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatMoney, formatTime, todayInTz } from "@/lib/utils/format";
import { snackReadyMessage, waLink } from "@/lib/whatsapp/links";
import { cn } from "@/lib/utils/cn";
import type { PrepChecklistCategory, PrepStage } from "@/types";

export const metadata: Metadata = { title: "Preparation" };

const STAGES: [PrepStage, string][] = [
  ["awaiting_collection_closure", "Awaiting collection closure"],
  ["ready_to_prepare", "Ready to prepare"],
  ["ingredients_purchased", "Ingredients purchased"],
  ["preparation_started", "Preparation started"],
  ["cooking_completed", "Cooking completed"],
  ["snacks_ready", "Snacks ready"],
  ["distribution_completed", "Distribution completed"],
];

const CHECKLIST_CATEGORIES: { value: PrepChecklistCategory; label: string }[] = [
  { value: "ingredient_prep", label: "Ingredient preparation" },
  { value: "cooking", label: "Cooking" },
  { value: "packaging", label: "Packaging" },
  { value: "hygiene", label: "Hygiene" },
  { value: "quality_inspection", label: "Quality inspection" },
  { value: "serving_setup", label: "Serving setup" },
  { value: "distribution_readiness", label: "Distribution readiness" },
];

export default async function PreparationPage({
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
  const today = todayInTz(tz);

  const [{ rows, summary }, tasks, purchases, checklists] = await Promise.all([
    getEventSummary(e),
    listPrepTasks(id),
    listPurchaseItems(id),
    listPrepChecklists(id),
  ]);

  const idx = STAGES.findIndex(([s]) => s === e.prep_stage);
  const editable = ["collection_closed", "payment_reconciliation", "food_planning", "preparation_started", "snacks_ready"].includes(e.status);
  const recipients = rows.filter((r) => r.status === "joined" && r.payment?.status === "paid" && r.profiles?.phone);
  const showReady = ["snacks_ready", "distribution_completed", "completed"].includes(e.status);

  const totalCheckDone = checklists.filter((c) => c.is_done).length;
  const prepProgress = checklists.length + tasks.length > 0
    ? Math.round(((totalCheckDone + tasks.filter((t) => t.is_done).length) / (checklists.length + tasks.length)) * 100)
    : 0;
  const pendingTasks = tasks.filter((t) => !t.is_done && t.status !== "completed").length;
  const overdueTasks = tasks.filter((t) => !t.is_done && t.due_date && t.due_date < today).length;
  const shortages = purchases.filter((p) => p.shortage_qty > 0 && p.status !== "purchased" && p.status !== "cancelled").length;
  const purchasedCount = purchases.filter((p) => p.status === "purchased").length;
  const mandatoryIncomplete = checklists.filter((c) => c.mandatory && !c.is_done).length;

  return (
    <div className="flex flex-col gap-5">
      <Flash error={error} />

      <section aria-label="Preparation dashboard" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Preparation progress" value={`${prepProgress}%`} tone={prepProgress === 100 ? "success" : undefined} />
        <Stat label="Pending tasks" value={pendingTasks} hint={overdueTasks ? `${overdueTasks} overdue` : undefined} tone={overdueTasks ? "danger" : undefined} />
        <Stat label="Ingredient shortages" value={shortages} tone={shortages ? "warning" : "success"} hint={`${purchasedCount}/${purchases.length} purchased`} />
        <Stat label="Readiness" value={mandatoryIncomplete === 0 ? "Ready" : `${mandatoryIncomplete} mandatory left`} tone={mandatoryIncomplete === 0 ? "success" : "warning"} />
      </section>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Confirmed paid" value={summary.paid} tone="success" />
        <Stat label="Complimentary" value={e.complimentary_portions} />
        <Stat label="Total portions" value={summary.portions} hint="Verified payments + complimentary" />
        <Stat label="Collected" value={formatMoney(summary.confirmed, e.currency)} />
      </section>

      <Card>
        <CardHeader><CardTitle>Cooking & preparation stage</CardTitle></CardHeader>
        <CardContent>
          {!editable && !["completed", "closed"].includes(e.status) ? (
            <p className="mb-3 rounded-xl bg-muted px-3 py-2 text-sm">
              Close registration on the Overview tab to unlock preparation. Only verified payments count toward portions.
            </p>
          ) : null}
          <ol className="flex flex-col gap-2">
            {STAGES.map(([stage, label], i) => {
              const done = i < idx;
              const current = i === idx;
              return (
                <li key={stage} className={cn("flex items-center justify-between gap-3 rounded-xl border px-3 py-2", current ? "border-primary bg-primary-soft" : "border-border")}>
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <span className={cn("flex size-6 items-center justify-center rounded-full text-xs", done ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
                      {done ? <Check className="size-3.5" aria-hidden /> : i + 1}
                    </span>
                    {label}{current ? <span className="text-xs font-medium text-primary">· current</span> : null}
                  </span>
                  {editable && i > 0 && i > idx ? (
                    <form action={setPrepStageAction}>
                      <input type="hidden" name="event_id" value={id} />
                      <input type="hidden" name="stage" value={stage} />
                      <SubmitButton size="sm" variant={i === idx + 1 ? "default" : "outline"}>Set</SubmitButton>
                    </form>
                  ) : null}
                </li>
              );
            })}
          </ol>
          <p className="mt-3 text-xs text-muted-foreground">
            Mandatory checklist items and blocked tasks must be resolved before marking “Snacks ready”.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>7-Category Preparation Checklist</CardTitle>
          {checklists.length === 0 ? (
            <form action={seedChecklistsAction}>
              <input type="hidden" name="event_id" value={id} />
              <SubmitButton size="sm" variant="outline">Load standard checklist</SubmitButton>
            </form>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          {checklists.length > 0 ? (
            <ul className="divide-y divide-border text-sm">
              {checklists.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                  <form action={toggleChecklistItemAction} className="flex items-center gap-3">
                    <input type="hidden" name="item_id" value={c.id} />
                    <input type="hidden" name="done" value={String(!c.is_done)} />
                    <button
                      aria-label={c.is_done ? `Mark ${c.title} incomplete` : `Mark ${c.title} complete`}
                      className={cn("flex size-6 items-center justify-center rounded-lg border", c.is_done ? "border-primary bg-primary text-primary-foreground" : "border-border")}
                    >
                      {c.is_done ? <Check className="size-3.5" /> : null}
                    </button>
                    <span className={cn(c.is_done && "text-muted-foreground line-through")}>{c.title}</span>
                  </form>
                  <div className="flex items-center gap-1.5">
                    <Badge tone="neutral">{CHECKLIST_CATEGORIES.find((x) => x.value === c.category)?.label ?? c.category}</Badge>
                    {c.mandatory ? <Badge tone="warning">Mandatory</Badge> : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
          <form action={addChecklistItemAction} className="grid gap-2 sm:grid-cols-[180px_1fr_auto_auto] sm:items-center">
            <input type="hidden" name="event_id" value={id} />
            <Select name="category" defaultValue="hygiene" aria-label="Checklist category">
              {CHECKLIST_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </Select>
            <Input name="title" required placeholder="Add checklist requirement" />
            <label className="flex items-center gap-1.5 text-xs font-semibold">
              <input type="checkbox" name="mandatory" className="size-4 accent-[rgb(var(--primary))]" /> Mandatory
            </label>
            <SubmitButton size="sm" variant="outline">Add</SubmitButton>
          </form>
        </CardContent>
      </Card>

      {purchases.length > 0 ? (
        <Card>
          <CardHeader><CardTitle>Purchasing workspace</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">Items start as “Planned”. Record actual purchase status and cost once bought.</p>
            <ul className="divide-y divide-border text-sm">
              {purchases.map((p) => (
                <li key={p.id} className="space-y-2 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-bold">{p.ingredient_name}</p>
                      <p className="text-xs text-muted-foreground">
                        Calculated: {p.calculated_qty} {p.unit} · In stock: {p.available_qty} {p.unit} · Shortage: {p.shortage_qty} {p.unit} · Est. {formatMoney(p.estimated_cost, e.currency)}
                      </p>
                    </div>
                    <Badge tone={p.status === "purchased" ? "success" : p.status === "ordered" ? "brand" : "warning"}>{p.status}</Badge>
                  </div>
                  <form action={updatePurchaseItemAction} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="event_id" value={id} />
                    <input type="hidden" name="item_id" value={p.id} />
                    <Input name="approved_qty" type="number" step="0.01" min="0" defaultValue={p.approved_qty} className="min-h-8 w-24 text-xs" aria-label="Approved qty" />
                    <Select name="status" defaultValue={p.status} className="min-h-8 w-32 text-xs" aria-label="Purchase status">
                      <option value="planned">Planned</option>
                      <option value="ordered">Ordered</option>
                      <option value="purchased">Purchased</option>
                      <option value="cancelled">Cancelled</option>
                    </Select>
                    <Input name="actual_cost" type="number" step="0.01" min="0" defaultValue={p.actual_cost ?? ""} placeholder="Actual cost" className="min-h-8 w-28 text-xs" />
                    <Input name="supplier" defaultValue={p.supplier ?? ""} placeholder="Supplier" className="min-h-8 w-32 text-xs" />
                    <SubmitButton size="sm" variant="outline">Update</SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Exceptions and complimentary portions</CardTitle></CardHeader>
          <CardContent>
            <form action={setComplimentaryAction} className="flex items-end gap-2">
              <input type="hidden" name="event_id" value={id} />
              <label className="flex-1 text-sm font-semibold">
                Free portions (guests, helpers)
                <Input name="complimentary" type="number" min="0" max="500" defaultValue={e.complimentary_portions} className="mt-1.5 font-normal" />
              </label>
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
        <CardHeader><CardTitle>Preparation tasks & items</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {tasks.length === 0 ? (
            <p className="text-sm text-muted-foreground">No items yet. Add ingredients to buy and tasks to do.</p>
          ) : (
            <ul className="divide-y divide-border">
              {tasks.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-3 py-2">
                  <form action={toggleTaskAction}>
                    <input type="hidden" name="task_id" value={t.id} />
                    <input type="hidden" name="done" value={String(!t.is_done)} />
                    <button
                      aria-label={t.is_done ? `Mark ${t.title} not done` : `Mark ${t.title} done`}
                      aria-pressed={t.is_done}
                      className={cn("flex size-7 items-center justify-center rounded-lg border", t.is_done ? "border-primary bg-primary text-primary-foreground" : "border-border")}
                    >
                      {t.is_done ? <Check className="size-4" aria-hidden /> : null}
                    </button>
                  </form>
                  <span className={cn("min-w-0 flex-1 text-sm", t.is_done && "text-muted-foreground line-through")}>
                    {t.title}{t.quantity ? <span className="text-muted-foreground"> · {t.quantity}</span> : null}
                    <span className="ml-2 text-xs uppercase text-muted-foreground">{t.kind}</span>
                  </span>
                  <form action={updatePrepTaskStatusAction} className="flex items-center gap-1.5">
                    <input type="hidden" name="event_id" value={id} />
                    <input type="hidden" name="task_id" value={t.id} />
                    <Select name="status" defaultValue={t.status ?? (t.is_done ? "completed" : "not_started")} className="min-h-8 w-32 text-xs" aria-label={`Status for ${t.title}`}>
                      <option value="not_started">Not Started</option>
                      <option value="in_progress">In Progress</option>
                      <option value="blocked">Blocked</option>
                      <option value="completed">Completed</option>
                    </Select>
                    <SubmitButton size="sm" variant="outline">Save</SubmitButton>
                  </form>
                  <form action={deleteTaskAction}>
                    <input type="hidden" name="task_id" value={t.id} />
                    <Button type="submit" variant="ghost" size="icon" aria-label={`Delete ${t.title}`}><Trash2 /></Button>
                  </form>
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
                  <li key={r.id}>
                    <a className={buttonVariants({ variant: "soft", className: "w-full justify-start" })} target="_blank" rel="noopener noreferrer" href={waLink(snackReadyMessage(e, tz), r.profiles!.phone)}>
                      <MessageCircle /> {r.profiles!.full_name}
                    </a>
                  </li>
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
