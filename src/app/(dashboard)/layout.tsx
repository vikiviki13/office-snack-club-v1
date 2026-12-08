import { AppShell } from "@/components/layout/app-shell";
import { requireOrgContext } from "@/lib/auth";
import { countUnread } from "@/lib/db/queries";
import { RealtimeRefresh } from "@/components/shared/realtime-refresh";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { profile, memberships, active, user } = await requireOrgContext();
  const unread = await countUnread(user.id);
  return (
    <AppShell profile={profile} memberships={memberships} active={active} unread={unread}>
      <RealtimeRefresh collection="notifications" where={[["user_id", user.id]]} />
      {children}
    </AppShell>
  );
}
