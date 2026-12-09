import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Clock, MapPin } from "lucide-react";
import { Logo, Flash } from "@/components/shared/common";
import { EventStatusBadge } from "@/components/shared/badges";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SubmitButton } from "@/components/shared/submit-button";
import { getContext } from "@/lib/auth";
import { getPublicEvent } from "@/lib/db/ops";
import { joinByTokenAction } from "@/features/events/actions";
import { formatDate, formatMoney, formatTime } from "@/lib/utils/format";
import { dishPhotoUrl } from "@/lib/media";

export const metadata: Metadata = { title: "Join the snack event", robots: { index: false } };

export default async function PublicEventPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> }) {
  const { token } = await params;
  const { error } = await searchParams;
  const [ev, ctx] = await Promise.all([getPublicEvent(token), getContext()]);

  if (!ev) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
        <Logo />
        <h1 className="text-2xl font-extrabold">This invitation isn’t valid</h1>
        <p className="text-sm text-muted-foreground">The link may be mistyped, or the organizer may have withdrawn the event.</p>
      </div>
    );
  }
  const photo = await dishPhotoUrl(ev.dish_photo_path, ev.org_id, true);
  const open = ev.status === "open_for_joining" && new Date(ev.collection_deadline) > new Date();
  const next = encodeURIComponent(`/e/${token}`);

  return (
    <div className="pt-safe mx-auto flex min-h-dvh max-w-md flex-col gap-5 px-4 py-8">
      <Link href="/" aria-label="Office Snack Club home"><Logo /></Link>
      <Card className="overflow-hidden">
        {photo ? <img src={photo} alt={ev.dish_name} className="h-48 w-full object-cover" /> : null}
        <div className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div><p className="text-sm text-muted-foreground">{ev.org_name}</p><h1 className="text-3xl font-extrabold">{ev.dish_name}</h1></div>
            <EventStatusBadge status={ev.status} />
          </div>
          {ev.dish_description ? <p className="mt-2 text-sm text-muted-foreground">{ev.dish_description}</p> : null}
          <ul className="mt-4 space-y-2 text-sm">
            <li className="flex items-center gap-2"><CalendarDays className="size-4 text-primary" aria-hidden /> {formatDate(ev.event_date, ev.timezone)}</li>
            <li className="flex items-center gap-2"><Clock className="size-4 text-primary" aria-hidden /> Serving {formatTime(ev.serving_time, ev.timezone)} · pay by {formatTime(ev.collection_deadline, ev.timezone)}</li>
            <li className="flex items-center gap-2"><MapPin className="size-4 text-primary" aria-hidden /> {ev.location}</li>
          </ul>
          <p className="mt-5 font-heading text-3xl font-extrabold">{formatMoney(ev.contribution_amount, ev.currency)} <span className="text-base font-semibold text-muted-foreground">per person</span></p>
        </div>
      </Card>

      <Flash error={error} />
      {!open ? (
        <p className="rounded-xl bg-muted p-3 text-center text-sm text-muted-foreground">This event isn’t open for joining right now.</p>
      ) : ctx ? (
        <form action={joinByTokenAction}>
          <input type="hidden" name="token" value={token} />
          <SubmitButton size="lg" className="w-full" pendingText="Joining…">Join and pay {formatMoney(ev.contribution_amount, ev.currency)}</SubmitButton>
        </form>
      ) : (
        <div className="flex flex-col gap-2">
          <Link href={`/register?next=${next}`} className={buttonVariants({ size: "lg" })}>Create account to join</Link>
          <Link href={`/login?next=${next}`} className={buttonVariants({ size: "lg", variant: "outline" })}>I already have an account</Link>
        </div>
      )}
      <p className="text-center text-xs text-muted-foreground">You pay through your own UPI app. The organizer confirms your payment.</p>
    </div>
  );
}
