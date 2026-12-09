import type { Metadata } from "next";
import { requireManager } from "@/lib/auth";
import { listMembers, listPendingInvitations } from "@/lib/db/queries";
import { Flash, PageHeader } from "@/components/shared/common";
import { CopyButton } from "@/components/shared/copy-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InviteForm } from "@/features/organizations/forms";
import {
  changeRoleAction,
  removeMemberAction,
  resendInvitationAction,
  revokeInvitationAction,
} from "@/features/organizations/actions";
import { formatDate } from "@/lib/utils/format";
import { can, ROLE_LABELS } from "@/lib/permissions";
import type { OrgRole } from "@/types";

export const metadata: Metadata = { title: "Members" };

const ROLES: OrgRole[] = [
  "owner",
  "admin",
  "organizer",
  "finance_manager",
  "payment_verifier",
  "food_coordinator",
  "preparation_team",
  "participant",
];

export default async function MembersPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; resent?: string }>;
}) {
  const sp = await searchParams;
  const { user, active, profile } = await requireManager();
  const [list, invites] = await Promise.all([listMembers(active.org_id), listPendingInvitations(active.org_id)]);
  const isAdmin = can(active.role, "member.manage", profile.is_super_admin);

  return (
    <>
      <PageHeader title="Members" description={`${list.length} people in ${active.organizations.name}.`} />
      <Flash error={sp.error} message={sp.resent ? "Invitation link refreshed. Copy it below." : undefined} />
      {sp.resent ? (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/40 p-3 text-xs">
          <span className="break-all">{sp.resent}</span>
          <CopyButton value={sp.resent} />
        </div>
      ) : null}

      <div className="flex flex-col gap-5">
        <Card>
          <CardHeader><CardTitle>Invite colleagues</CardTitle></CardHeader>
          <CardContent><InviteForm canInviteAdmins={isAdmin} /></CardContent>
        </Card>

        <Card className="divide-y divide-border">
          {list.map((m) => {
            const p = m.profile;
            return (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{p?.full_name}{m.user_id === user.id ? " (you)" : ""}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {p?.email}{p?.department ? ` · ${p.department}` : ""}
                  </p>
                </div>
                {isAdmin && m.user_id !== user.id ? (
                  <div className="flex items-center gap-2">
                    <form action={changeRoleAction} className="flex items-center gap-2">
                      <input type="hidden" name="user_id" value={m.user_id} />
                      <Select name="role" defaultValue={m.role} aria-label={`Role for ${p?.full_name}`} className="min-h-9 w-44">
                        {ROLES.map((r) => (
                          <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                        ))}
                      </Select>
                      <Button type="submit" size="sm" variant="outline">Save</Button>
                    </form>
                    <form action={removeMemberAction}>
                      <input type="hidden" name="user_id" value={m.user_id} />
                      <Button type="submit" size="sm" variant="ghost" className="text-danger">Remove</Button>
                    </form>
                  </div>
                ) : (
                  <Badge tone={m.role === "participant" ? "neutral" : "brand"}>{ROLE_LABELS[m.role] ?? m.role}</Badge>
                )}
              </div>
            );
          })}
        </Card>

        {invites.length ? (
          <Card>
            <CardHeader><CardTitle>Pending invitations</CardTitle></CardHeader>
            <CardContent className="divide-y divide-border p-0 px-5 pb-2">
              {invites.map((i) => (
                <div key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <span className="min-w-0 truncate">
                    {i.email ?? "Anyone with the link"} · {ROLE_LABELS[i.role as OrgRole] ?? i.role} · expires {formatDate(i.expires_at, active.organizations.timezone)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <form action={resendInvitationAction}>
                      <input type="hidden" name="invitation_id" value={i.id} />
                      <Button type="submit" size="sm" variant="outline">Resend</Button>
                    </form>
                    <form action={revokeInvitationAction}>
                      <input type="hidden" name="invitation_id" value={i.id} />
                      <Button type="submit" size="sm" variant="ghost">Revoke</Button>
                    </form>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
