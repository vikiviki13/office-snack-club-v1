import type { Metadata } from "next";
import Link from "next/link";
import { requireOrgContext } from "@/lib/auth";
import { listNotifications } from "@/lib/db/queries";
import { PageHeader, EmptyState } from "@/components/shared/common";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { markAllReadAction, markNotificationReadAction } from "@/features/notifications/actions";
import { timeAgo } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const { user } = await requireOrgContext();
  const list = await listNotifications(user.id);
  const unread = list.filter((n) => !n.read_at).length;
  return (
    <>
      <PageHeader title="Notifications" description={unread ? `${unread} unread` : "You’re all caught up."} actions={unread ? <form action={markAllReadAction}><Button type="submit" variant="outline">Mark all read</Button></form> : null} />
      {list.length === 0 ? <EmptyState title="Nothing yet" body="Event updates, payment confirmations and snack-ready alerts show up here." /> : (
        <ul className="flex flex-col gap-2">
          {list.map((n) => (
            <li key={n.id}>
              <Card className={cn("flex items-start gap-3 p-4", !n.read_at && "border-primary/40 bg-primary-soft/40")}>
                <div className="min-w-0 flex-1">
                  <p className="font-bold">{n.title}</p>
                  <p className="mt-0.5 whitespace-pre-line text-sm">{n.body}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{timeAgo(n.created_at)}</p>
                  <div className="mt-2 flex gap-3 text-sm font-semibold">
                    {n.link ? <Link href={n.link} className="text-primary">Open</Link> : null}
                    {!n.read_at ? <form action={markNotificationReadAction}><input type="hidden" name="id" value={n.id} /><button className="text-muted-foreground">Mark read</button></form> : null}
                  </div>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
