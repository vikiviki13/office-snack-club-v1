import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Logo } from "@/components/shared/common";
import { requireContext } from "@/lib/auth";
import { CreateOrgForm } from "@/features/organizations/forms";

export const metadata: Metadata = { title: "Set up your office" };

export default async function Onboarding() {
  const ctx = await requireContext();
  if (ctx.active) redirect("/dashboard");
  return (
    <div className="pt-safe mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-4 py-10">
      <Logo />
      <Card className="p-6">
        <h1 className="text-2xl font-extrabold">Set up your office</h1>
        <p className="mt-1 text-sm text-muted-foreground">Create an organization for your team. You’ll be its admin and can invite colleagues next.</p>
        <div className="mt-5"><CreateOrgForm /></div>
      </Card>
      <p className="text-center text-sm text-muted-foreground">Joining a colleague’s club? Open the invitation link they sent you. <Link href="/login" className="font-semibold text-primary">Use a different account</Link></p>
    </div>
  );
}
