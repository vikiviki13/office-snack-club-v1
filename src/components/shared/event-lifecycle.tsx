import { Check, Circle, Clock3 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils/format";
import { eventLifecycle, type LifecycleLog } from "@/features/events/lifecycle";
import type { SnackEvent } from "@/types";

export function EventLifecycle({ event, logs, timezone }: { event: SnackEvent; logs: LifecycleLog[]; timezone: string }) {
  const steps = eventLifecycle(event.status, logs, event.created_at);
  const current = steps.find((step) => step.state === "current");
  return (
    <Card>
      <CardHeader><CardTitle>Event progress</CardTitle><p className="text-sm text-muted-foreground">Authoritative status: <span className="font-semibold capitalize">{event.status.replaceAll("_", " ")}</span></p></CardHeader>
      <CardContent>
        {event.status === "cancelled" ? <p className="mb-3 rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">This event is cancelled. Its progress is preserved below; lifecycle actions are unavailable.</p> : null}
        <ol className="relative grid gap-0 sm:grid-cols-2 lg:grid-cols-1" aria-label="Event lifecycle">
          {steps.map((step, index) => {
            const Icon = step.state === "complete" ? Check : step.state === "current" ? Clock3 : Circle;
            return (
              <li key={step.id} className="relative flex min-h-[4.5rem] gap-3 pb-4 last:pb-0">
                {index < steps.length - 1 ? <span aria-hidden className="absolute left-[15px] top-8 h-[calc(100%-1rem)] w-px bg-border sm:hidden lg:block" /> : null}
                <span className={`relative z-10 mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full ${step.state === "complete" ? "bg-primary text-primary-foreground" : step.state === "current" ? "bg-warning-soft text-foreground" : "border border-border bg-surface text-muted-foreground"}`}>
                  <Icon className="size-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <p className="text-sm font-semibold">{step.label}</p>
                    <span className="text-xs capitalize text-muted-foreground">{step.state}</span>
                  </div>
                  {step.at ? <p className="mt-0.5 text-xs text-muted-foreground">{formatDateTime(step.at, timezone)}{step.actor ? ` · ${step.actor}` : ""}</p> : null}
                  {step.id === "preparation" && current?.id === step.id ? <p className="mt-0.5 text-xs text-muted-foreground">Current prep stage: {event.prep_stage.replaceAll("_", " ")}</p> : null}
                </div>
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}
