import type { Metadata } from "next";
import { requireManager } from "@/lib/auth";
import { listMembers, listPendingInvitations } from "@/lib/db/queries";
import { PageHeader } from "@/components/shared/common";
import { Flash } from "@/components/shared/common";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/shared/confirm-submit";
import { InviteForm } from "@/features/organizations/forms";
import { changeRoleAction, removeMemberAction, revokeInvitationAction } from "@/features/organizations/actions";
import { formatDate } from "@/lib/utils/format";
import { can } from "@/lib/permissions";

export const metadata: Metadata = { title: "Members" };

export default async function MembersPage({ searchParams }: { searchParams: Promise<{ error?: string; message?: string }> }) {
  const { user, active, profile } = await requireManager();
  const params = await searchParams;
  const [list, invites] = await Promise.all([listMembers(active.org_id), listPendingInvitations(active.org_id)]);
  const isAdmin = can(active.role, "member.manage", profile.is_super_admin);
  return (
    <>
      <PageHeader title="Members" description={`${list.length} people in ${active.organizations.name}.`} />
      <Flash error={params.error} message={params.message} />
      <div className="flex flex-col gap-5">
        <Card><CardHeader><CardTitle>Invite colleagues</CardTitle></CardHeader><CardContent><InviteForm canInviteAdmins={isAdmin} /></CardContent></Card>
        <Card className="divide-y divide-border">
          {list.map((m) => {
            const p = m.profile;
            return (
              <div key={m.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary">{(p?.full_name || p?.email || "?").split(/\s+/).map((s) => s[0]).slice(0, 2).join("").toUpperCase()}</span>
                  <div className="min-w-0"><p className="truncate font-semibold">{p?.full_name ?? "Member"}{m.user_id === user.id ? " (you)" : ""}</p><p className="truncate text-xs text-muted-foreground">{p?.email}</p><p className="mt-1 text-xs text-muted-foreground">Joined {formatDate(m.created_at)}</p></div>
                </div>
                {isAdmin && m.user_id !== user.id ? (
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    <ConfirmSubmit action={changeRoleAction} fields={{ user_id: m.user_id }} label="Save role" title={`Change ${p?.full_name ?? "this member"}’s role?`} description="The change takes effect immediately and is recorded in organization activity." confirmLabel="Save role" variant="outline" className="flex flex-wrap items-center gap-2">
                      <Select name="role" defaultValue={m.role} aria-label={`New role for ${p?.full_name ?? "member"}`} className="min-h-10 w-full sm:w-40"><option value="participant">Participant</option><option value="organizer">Organizer</option><option value="admin">Administrator</option></Select>
                    </ConfirmSubmit>
                    <ConfirmSubmit action={removeMemberAction} fields={{ user_id: m.user_id }} label="Remove" title={`Remove ${p?.full_name ?? "this member"}?`} description="They will lose access to this organization. The final administrator is protected by the database transaction." confirmLabel="Remove member" variant="danger" />
                  </div>
                ) : <Badge tone={m.role === "participant" ? "neutral" : "brand"}>{m.role === "admin" ? "Administrator" : m.role === "organizer" ? "Organizer" : "Participant"}</Badge>}
              </div>
            );
          })}
        </Card>
        {isAdmin ? <p className="-mt-3 px-1 text-xs text-muted-foreground">At least one administrator must remain in the organization. The server blocks a role change or removal that would leave none.</p> : null}
        {invites.length ? (
          <Card>
            <CardHeader><CardTitle>Pending invitations</CardTitle></CardHeader>
            <CardContent className="divide-y divide-border p-0 px-5 pb-2">
              {invites.map((i) => (
                <div key={i.id} className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0"><p className="truncate font-semibold">{i.email ?? "Anyone with the link"}</p><p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><Badge tone="neutral">Pending</Badge><span>{i.role === "admin" ? "Administrator" : i.role}</span><span>Expires {formatDate(i.expires_at)}</span></p></div>
                  <ConfirmSubmit action={revokeInvitationAction} fields={{ invitation_id: i.id }} label="Revoke invite" title="Revoke this invitation?" description="The invitation link will stop working immediately." confirmLabel="Revoke invitation" variant="outline" />
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
