"use client";

import { Button } from "@/components/ui/button";

export default function DashboardError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section role="alert" className="mx-auto max-w-lg rounded-2xl border border-danger/30 bg-surface p-6 text-center shadow-card">
      <h1 className="text-xl font-extrabold">We couldn’t load this page</h1>
      <p className="mt-2 text-sm text-muted-foreground">Your data is unchanged. Check your connection and try again.</p>
      <Button className="mt-4" onClick={() => reset()}>Try again</Button>
    </section>
  );
}
