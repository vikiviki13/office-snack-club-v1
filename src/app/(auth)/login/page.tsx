import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getContext } from "@/lib/auth";
import { LoginForm } from "@/features/authentication/forms";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  if (await getContext()) redirect("/dashboard");
  const sp = await searchParams;
  return (
    <>
      <h1 className="mb-1 text-2xl font-extrabold">Welcome back</h1>
      <p className="mb-5 text-sm text-muted-foreground">Sign in to join today’s snack event.</p>
      <LoginForm next={sp.next} notice={sp.error} />
    </>
  );
}
