import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Flash, Logo } from "@/components/shared/common";
import { SubmitButton } from "@/components/shared/submit-button";
import { getContext } from "@/lib/auth";
import { acceptInvitationAction } from "@/features/organizations/actions";

export const metadata: Metadata = { title: "Join your team", robots: { index: false } };

export default async function InvitePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> }) {
  const { token } = await params;
  const { error } = await searchParams;
  const ctx = await getContext();
  if (!ctx) redirect(`/login?next=${encodeURIComponent(`/invite/${token}`)}`);
  return (
    <div className="pt-safe mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-4 py-10">
      <Logo />
      <Card className="p-6">
        <h1 className="text-xl font-extrabold">You’ve been invited to a snack club</h1>
        <p className="mt-2 text-sm text-muted-foreground">Signed in as {ctx.profile?.email}. Accept to join the organization and see its snack events.</p>
        <div className="mt-4"><Flash error={error} /></div>
        <form action={acceptInvitationAction}>
          <input type="hidden" name="token" value={token} />
          <SubmitButton size="lg" className="w-full" pendingText="Joining…">Accept invitation</SubmitButton>
        </form>
      </Card>
    </div>
  );
}
