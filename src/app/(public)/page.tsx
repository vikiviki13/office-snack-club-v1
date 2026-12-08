import Link from "next/link";
import { CheckCircle2, MessageCircle, QrCode, ShieldCheck, Smartphone } from "lucide-react";
import { Logo } from "@/components/shared/common";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { InstallApp } from "@/components/shared/pwa";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

const steps = [
  { t: "Create the event", d: "Pick the dish, the contribution, the deadline and where it’s served." },
  { t: "Colleagues join and pay", d: "Everyone gets their own UPI QR and payment reference." },
  { t: "You verify each payment", d: "Match the transaction reference, then mark it paid. Nothing is assumed." },
  { t: "Snacks are ready", d: "Only confirmed participants get the alert, in the app and on WhatsApp." },
];

export default function Landing() {
  return (
    <div className="pt-safe min-h-dvh">
      <header className="mx-auto flex h-16 max-w-5xl items-center justify-between px-5">
        <Logo />
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <Link href="/login" className={cn(buttonVariants({ variant: "ghost" }), "hidden sm:inline-flex")}>Sign in</Link>
          <Link href="/register" className={buttonVariants()}>Get started</Link>
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-5xl gap-10 px-5 pb-16 pt-10 md:grid-cols-[1.1fr_0.9fr] md:items-center md:pt-16">
          <div>
            <h1 className="text-5xl font-extrabold leading-[1.05] sm:text-6xl">Dish is yours.</h1>
            <p className="mt-4 max-w-md text-lg text-muted-foreground">Pay ₹30. Join the fun. Enjoy the snacks. One event, one payment flow, one confirmed list — no more chasing people in the office WhatsApp group.</p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link href="/register" className={buttonVariants({ size: "lg" })}>Start your snack club</Link>
              <Link href="/login" className={buttonVariants({ size: "lg", variant: "outline" })}>I have an account</Link>
              <InstallApp />
            </div>
          </div>

          <div aria-label="Example event" className="rounded-2xl border border-border bg-surface p-5 shadow-card">
            <p className="text-xs font-semibold text-muted-foreground">Example event</p>
            <h2 className="mt-1 text-2xl font-extrabold">Onion Bajji</h2>
            <p className="text-sm text-muted-foreground">Serving 4:45 PM · Office Cafeteria · ₹30 each</p>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label="16 of 20 paid"><div className="h-full w-[80%] rounded-full bg-primary" /></div>
            <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
              <div><dt className="text-xs text-muted-foreground">Joined</dt><dd className="font-heading text-xl font-extrabold">20</dd></div>
              <div><dt className="text-xs text-muted-foreground">Paid</dt><dd className="font-heading text-xl font-extrabold text-success">16</dd></div>
              <div><dt className="text-xs text-muted-foreground">Collected</dt><dd className="font-heading text-xl font-extrabold">₹480</dd></div>
            </dl>
            <p className="mt-4 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">16 confirmed portions. 4 still pending.</p>
          </div>
        </section>

        <section className="border-y border-border bg-surface">
          <div className="mx-auto max-w-5xl px-5 py-14">
            <h2 className="text-3xl font-extrabold">From idea to snacks in four steps</h2>
            <ol className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {steps.map((s, i) => (
                <li key={s.t} className="flex gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-soft font-heading text-sm font-extrabold text-primary">{i + 1}</span>
                  <div><h3 className="font-bold">{s.t}</h3><p className="mt-1 text-sm text-muted-foreground">{s.d}</p></div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto grid max-w-5xl gap-8 px-5 py-14 sm:grid-cols-2">
          {[
            { i: QrCode, t: "A UPI QR for every person", d: "Amount and reference are filled in, so organizers can match each payment." },
            { i: ShieldCheck, t: "Honest about payments", d: "A scan or a screenshot never marks anyone paid. Organizers confirm each transaction." },
            { i: MessageCircle, t: "WhatsApp, the way offices work", d: "Share invitations, reminders and the snacks-ready message in one tap." },
            { i: Smartphone, t: "Installs like an app", d: "Add it to your home screen on Android or iPhone. No app store needed." },
          ].map(({ i: Icon, t, d }) => (
            <div key={t} className="flex gap-3">
              <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
              <div><h3 className="font-bold">{t}</h3><p className="mt-1 text-sm text-muted-foreground">{d}</p></div>
            </div>
          ))}
        </section>

        <section className="mx-auto max-w-5xl px-5 pb-16">
          <div className="flex flex-col items-start justify-between gap-4 rounded-2xl bg-secondary p-6 text-secondary-foreground sm:flex-row sm:items-center">
            <p className="flex items-center gap-2 text-lg font-bold"><CheckCircle2 className="size-5" aria-hidden /> Make snack coordination effortless.</p>
            <Link href="/register" className={buttonVariants({ variant: "default" })}>Create your club</Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-sm text-muted-foreground">
          <span>Office Snack Club · Dish is yours. ❤️</span>
          <span className="flex gap-4"><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link></span>
        </div>
      </footer>
    </div>
  );
}
