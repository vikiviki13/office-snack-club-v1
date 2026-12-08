import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getContext } from "@/lib/auth";
import { RegisterForm } from "@/features/authentication/forms";

export const metadata: Metadata = { title: "Create account" };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getContext()) redirect("/dashboard");
  const sp = await searchParams;
  return (
    <>
      <h1 className="mb-1 text-2xl font-extrabold">Create your account</h1>
      <p className="mb-5 text-sm text-muted-foreground">Pay ₹30. Join the fun. Enjoy the snacks.</p>
      <RegisterForm next={sp.next} />
    </>
  );
}
