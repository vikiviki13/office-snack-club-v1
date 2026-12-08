import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getContext } from "@/lib/auth";
import { ForgotForm } from "@/features/authentication/forms";

export const metadata: Metadata = { title: "Reset password" };

export default async function ForgotPage() {
  if (await getContext()) redirect("/dashboard");
  return (
    <>
      <h1 className="mb-1 text-2xl font-extrabold">Reset your password</h1>
      <p className="mb-5 text-sm text-muted-foreground">We’ll email you a link to choose a new one.</p>
      <ForgotForm />
    </>
  );
}
