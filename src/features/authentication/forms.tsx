"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, updateProfile, type User } from "firebase/auth";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Flash } from "@/components/shared/common";
import { SubmitButton } from "@/components/shared/submit-button";
import { Button } from "@/components/ui/button";
import { clientAuth } from "@/lib/firebase/client";
import { forgotSchema, loginSchema, registerSchema } from "@/lib/validations";
import { safeNext } from "@/lib/auth-paths";
import { updateProfileAction } from "./actions";
import type { ActionState } from "@/types";

type Errors = Record<string, string>;
const PENDING_REGISTRATION_KEY = "osc-pending-registration-profile";

function authMessage(e: unknown): string {
  const code = (e as { code?: string })?.code ?? "";
  if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email"].includes(code)) return "Email or password is incorrect.";
  if (code === "auth/email-already-in-use") return "An account with this email already exists.";
  if (code === "auth/too-many-requests") return "Too many attempts. Wait a few minutes and try again.";
  if (code === "auth/network-request-failed") return "No connection. Check your internet and try again.";
  if (code === "auth/operation-not-allowed") return "Email/password sign-in isn't enabled in Firebase yet.";
  return "Something went wrong. Try again.";
}

function fieldErrors(issues: { path: PropertyKey[]; message: string }[]): Errors {
  const out: Errors = {};
  for (const i of issues) out[String(i.path[0])] ??= i.message;
  return out;
}

/** Turns a signed-in Firebase user into the server's httpOnly session cookie, then does a full navigation so the cookie is used. */
async function startSession(user: User, next: string, extra: { fullName?: string; phone?: string } = {}) {
  const idToken = await user.getIdToken(true);
  let profile = extra;
  if (!profile.fullName) {
    try {
      const pending = JSON.parse(localStorage.getItem(PENDING_REGISTRATION_KEY) ?? "null") as { email?: string; fullName?: string; phone?: string } | null;
      if (pending?.email && user.email && pending.email.toLowerCase() === user.email.toLowerCase()) profile = { fullName: pending.fullName, phone: pending.phone };
    } catch { /* damaged browser state cannot block sign-in */ }
  }
  const res = await fetch("/api/auth/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken, ...profile }) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "session");
  try { localStorage.removeItem(PENDING_REGISTRATION_KEY); } catch { /* the server profile is already saved */ }
  window.location.assign(safeNext(next));
}

export function LoginForm({ next, notice }: { next?: string; notice?: string }) {
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string | undefined>(notice);
  const [busy, setBusy] = useState(false);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = loginSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({}); setError(undefined); setBusy(true);
    try {
      const cred = await signInWithEmailAndPassword(clientAuth(), parsed.data.email, parsed.data.password);
      await startSession(cred.user, next ?? "/dashboard");
    } catch (err) {
      setError(err instanceof Error && !("code" in err) ? err.message : authMessage(err));
      setBusy(false);
    }
  }
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <Flash error={error} />
      <Field label="Email" htmlFor="email" error={errors.email}><Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required aria-invalid={Boolean(errors.email)} /></Field>
      <Field label="Password" htmlFor="password" error={errors.password}><Input id="password" name="password" type="password" autoComplete="current-password" required aria-invalid={Boolean(errors.password)} /></Field>
      <div className="flex justify-end"><Link href="/forgot-password" className="text-sm font-semibold text-primary">Forgot password?</Link></div>
      <Button type="submit" size="lg" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
      <p className="text-center text-sm text-muted-foreground">New here? <Link className="font-semibold text-primary" href={`/register${next ? `?next=${encodeURIComponent(next)}` : ""}`}>Create an account</Link></p>
    </form>
  );
}

export function RegisterForm({ next }: { next?: string }) {
  const [errors, setErrors] = useState<Errors>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = registerSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({}); setError(undefined); setBusy(true);
    try {
      try { localStorage.setItem(PENDING_REGISTRATION_KEY, JSON.stringify({ email: parsed.data.email, fullName: parsed.data.full_name, phone: parsed.data.phone })); } catch { /* the authenticated session request remains the primary persistence path */ }
      const cred = await createUserWithEmailAndPassword(clientAuth(), parsed.data.email, parsed.data.password);
      await updateProfile(cred.user, { displayName: parsed.data.full_name });
      await sendEmailVerification(cred.user).catch(() => undefined); // best effort; verification is not required to use the app
      await startSession(cred.user, next ?? "/dashboard", { fullName: parsed.data.full_name, phone: parsed.data.phone });
    } catch (err) {
      if ((err as { code?: string })?.code === "auth/email-already-in-use") {
        try { localStorage.removeItem(PENDING_REGISTRATION_KEY); } catch { /* ignore unavailable browser storage */ }
      }
      setError(err instanceof Error && !("code" in err) ? err.message : authMessage(err));
      setBusy(false);
    }
  }
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <Flash error={error} />
      <Field label="Full name" htmlFor="full_name" error={errors.full_name}><Input id="full_name" name="full_name" autoComplete="name" required /></Field>
      <Field label="Work email" htmlFor="email" error={errors.email}><Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required /></Field>
      <Field label="Mobile number (optional)" htmlFor="phone" error={errors.phone} hint="Used for WhatsApp reminders from your organizer."><Input id="phone" name="phone" type="tel" autoComplete="tel" inputMode="tel" placeholder="+919876543210" /></Field>
      <Field label="Password" htmlFor="password" error={errors.password} hint="At least 8 characters with a letter and a number."><Input id="password" name="password" type="password" autoComplete="new-password" required /></Field>
      <Button type="submit" size="lg" disabled={busy}>{busy ? "Creating account…" : "Create account"}</Button>
      <p className="text-center text-sm text-muted-foreground">Already registered? <Link className="font-semibold text-primary" href="/login">Sign in</Link></p>
    </form>
  );
}

export function ForgotForm() {
  const [errors, setErrors] = useState<Errors>({});
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = forgotSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({}); setBusy(true);
    try { await sendPasswordResetEmail(clientAuth(), parsed.data.email); } catch { /* same answer whether or not the account exists */ }
    setDone(true); setBusy(false);
  }
  if (done) return <Flash message="If that email has an account, a reset link is on its way. Firebase will let you choose a new password, then you can sign in here." />;
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <Field label="Email" htmlFor="email" error={errors.email}><Input id="email" name="email" type="email" autoComplete="email" required /></Field>
      <Button type="submit" size="lg" disabled={busy}>{busy ? "Sending…" : "Send reset link"}</Button>
      <Link href="/login" className="text-center text-sm font-semibold text-primary">Back to sign in</Link>
    </form>
  );
}

export function ProfileForm({ name, phone, email }: { name: string; phone: string | null; email: string }) {
  const [state, action] = useActionState(updateProfileAction, {} as ActionState);
  return (
    <form action={action} className="flex max-w-md flex-col gap-4" noValidate>
      <Flash error={state.error} message={state.message} />
      <Field label="Email" htmlFor="email" hint="Your sign-in email can’t be changed here."><Input id="email" value={email} readOnly disabled /></Field>
      <Field label="Full name" htmlFor="full_name" error={state.fieldErrors?.full_name}><Input id="full_name" name="full_name" defaultValue={name} required /></Field>
      <Field label="Mobile number" htmlFor="phone" error={state.fieldErrors?.phone}><Input id="phone" name="phone" type="tel" defaultValue={phone ?? ""} placeholder="+919876543210" /></Field>
      <div><SubmitButton pendingText="Saving…">Save changes</SubmitButton></div>
    </form>
  );
}
