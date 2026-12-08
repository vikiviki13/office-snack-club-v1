import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireOrgContext } from "@/lib/auth";
import { listAllOrganizations } from "@/lib/db/queries";
import { PageHeader } from "@/components/shared/common";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatDate } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Platform" };

export default async function PlatformPage() {
  const { profile } = await requireOrgContext();
  if (!profile.is_super_admin) notFound();
  const counts = await listAllOrganizations();
  return (
    <>
      <PageHeader title="Platform" description="Super admin overview of every organization on this installation." />
      <Card className="divide-y divide-border">
        {counts.map((o) => (
          <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
            <div><p className="font-bold">{o.name} {o.is_demo ? <Badge tone="warning">Demo</Badge> : null}</p><p className="text-xs text-muted-foreground">Created {formatDate(o.created_at)}</p></div>
            <p className="text-muted-foreground">{o.members} members · {o.events} events</p>
          </div>
        ))}
      </Card>
      <p className="mt-3 text-xs text-muted-foreground">To grant super-admin, set is_super_admin to true on your document in the Firestore users collection (Firebase console). It cannot be changed from the app.</p>
    </>
  );
}
