import type { Metadata } from "next";
import { requireManager } from "@/lib/auth";
import { getEvent } from "@/features/events/queries";
import { listEventLogs } from "@/lib/db/queries";
import { EmptyState } from "@/components/shared/common";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime, timeAgo } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Event activity" };

export default async function EventActivityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { active } = await requireManager();
  await getEvent(id);
  const logs = await listEventLogs(id, 100);
  const tz = active.organizations.timezone;

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHeader>
          <CardTitle>Audit & activity timeline</CardTitle>
        </CardHeader>
        <CardContent>
          {logs.length === 0 ? (
            <EmptyState title="No activity recorded" body="Lifecycle transitions, payments, and updates appear here." />
          ) : (
            <ul className="divide-y divide-border text-sm">
              {logs.map((l) => (
                <li key={l.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
                  <div className="min-w-0">
                    <p className="font-semibold">{l.action.replaceAll(".", " · ").replaceAll("_", " ")}</p>
                    {l.reason ? <p className="text-xs text-muted-foreground">Reason: {l.reason}</p> : null}
                    {l.entity_type ? <p className="text-xs text-muted-foreground">{l.entity_type} · {formatDateTime(l.created_at, tz)}</p> : null}
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(l.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
