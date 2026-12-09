import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { requireOrgContext } from "@/lib/auth";
import { getPaymentFor, getPaymentSettings } from "@/lib/db/queries";
import { Card, CardContent } from "@/components/ui/card";
import { CopyButton } from "@/components/shared/copy-button";
import { PaymentStatusBadge, DemoBadge } from "@/components/shared/badges";
import { QrPayment } from "@/components/payments/qr-payment";
import { SubmitPaymentForm } from "@/features/payments/payment-form";
import { RealtimeRefresh } from "@/components/shared/realtime-refresh";
import { signedUrl } from "@/lib/storage";
import { buildUpiUri } from "@/lib/payments/upi";
import { appUrl } from "@/lib/env";
import { formatDate, formatMoney, formatTime } from "@/lib/utils/format";
import { buttonVariants } from "@/components/ui/button";
import { paymentRequestMessage, waLink } from "@/lib/whatsapp/links";

export const metadata: Metadata = { title: "Payment" };

export default async function PayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[A-Za-z0-9]{8,40}$/.test(id)) notFound();
  const { active, user } = await requireOrgContext();
  const found = await getPaymentFor(user.id, id);
  if (!found) notFound();
  const { pay, ev, payerName: payer, mine } = found;
  const settings = await getPaymentSettings(pay.org_id);
  const tz = active.organizations.timezone;
  const open = ["open_for_joining", "collection_closing"].includes(ev.status);
  const canSubmit = mine && open && ["pending", "rejected", "failed"].includes(pay.status);

  const upiId = ev.upi_id_override || settings?.upi_id;
  const customQrUrl = settings?.qr_image_path ? await signedUrl(settings.qr_image_path, 300) : null;
  let uri: string | null = null;
  if (upiId && mine && ["pending", "rejected", "failed"].includes(pay.status)) {
    try {
      uri = buildUpiUri({ payeeVpa: upiId, payeeName: settings?.payee_name || "Office Snack Club", amount: pay.amount, currency: pay.currency, note: `${ev.dish_name} ${pay.reference}`, reference: pay.reference });
    } catch { uri = null; }
  }
  const pageUrl = `${appUrl()}/pay/${pay.id}`;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-5">
      <RealtimeRefresh collection="payments" where={[["user_id", pay.user_id]]} />
      <div>
        <p className="text-sm text-muted-foreground">{ev.title}</p>
        <h1 className="text-3xl font-extrabold">{ev.dish_name}</h1>
        <p className="text-sm text-muted-foreground">{formatDate(ev.event_date, tz)} · serving {formatTime(ev.serving_time, tz)} · {ev.location}</p>
      </div>

      <Card>
        <CardContent className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div><p className="text-xs text-muted-foreground">Amount to pay</p><p className="font-heading text-4xl font-extrabold">{formatMoney(pay.amount, pay.currency)}</p></div>
            <div className="flex flex-col items-end gap-1">{pay.is_demo ? <DemoBadge /> : null}<PaymentStatusBadge status={pay.status} /></div>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Participant</dt><dd className="font-semibold">{payer}</dd>
            <dt className="text-muted-foreground">Pay to</dt><dd className="font-semibold">{settings?.payee_name || "—"}{settings?.upi_id ? <span className="font-normal text-muted-foreground"> · {settings.upi_id}</span> : null}</dd>
            <dt className="text-muted-foreground">Reference</dt><dd className="font-mono text-[13px]">{pay.reference}</dd>
            {pay.upi_txn_ref ? (<><dt className="text-muted-foreground">Your UPI ref</dt><dd className="font-mono text-[13px]">{pay.upi_txn_ref}</dd></>) : null}
          </dl>
        </CardContent>
      </Card>

      {pay.status === "paid" ? <Banner icon={CheckCircle2} tone="success" title="Payment confirmed" body="The organizer verified your payment. See you at the cafeteria!" /> : null}
      {pay.status === "awaiting_verification" ? <Banner icon={Clock} tone="brand" title="Waiting for the organizer" body="You’ve submitted your reference. You’ll get a notification as soon as it is verified. Nothing more to do." /> : null}
      {pay.status === "rejected" ? <Banner icon={XCircle} tone="danger" title="Payment rejected" body={`${pay.rejection_reason ?? "The organizer couldn’t match this payment."} You can pay again or fix the reference below.`} /> : null}
      {pay.status === "expired" ? <Banner icon={Clock} tone="neutral" title="Payment request expired" body="Collection closed before this was paid. Ask the organizer if they can still accept it." /> : null}

      {mine && (uri || customQrUrl) ? (
        <Card><CardContent className="space-y-4">
          {uri ? <QrPayment uri={uri} fileName={pay.reference} /> : null}
          {customQrUrl ? (
            <div className="flex flex-col items-center gap-2">
              <p className="text-xs font-semibold text-muted-foreground">Organizer QR code</p>
              <img src={customQrUrl} alt="Organizer UPI QR code" className="size-56 rounded-2xl border border-border bg-white object-contain p-2" />
            </div>
          ) : null}
          {(ev.payment_instructions || settings?.instructions) ? <p className="mt-4 rounded-lg bg-muted p-3 text-sm">{ev.payment_instructions || settings?.instructions}</p> : null}
        </CardContent></Card>
      ) : mine && ["pending", "rejected", "failed"].includes(pay.status) ? (
        <Banner icon={XCircle} tone="warning" title="Payment details not set up" body="The organizer hasn’t added a UPI ID yet. Ask them to open Settings → Payments." />
      ) : null}

      {canSubmit ? (
        <Card><CardContent>
          <h2 className="mb-3 text-lg font-bold">After you pay</h2>
          <SubmitPaymentForm paymentId={pay.id} />
        </CardContent></Card>
      ) : mine && ["pending", "rejected"].includes(pay.status) && !open ? <p className="text-sm text-muted-foreground">Collection is closed, so new submissions aren’t accepted here.</p> : null}

      {mine ? (
        <div className="flex flex-wrap gap-2">
          <CopyButton value={pageUrl} label="Copy payment page link" />
          <a className={buttonVariants({ variant: "outline", size: "sm" })} target="_blank" rel="noopener noreferrer" href={waLink(paymentRequestMessage(ev, payer.split(" ")[0], pay.reference, pageUrl))}>Share payment request</a>
        </div>
      ) : null}
    </div>
  );
}

function Banner({ icon: Icon, tone, title, body }: { icon: typeof Clock; tone: "success" | "brand" | "danger" | "neutral" | "warning"; title: string; body: string }) {
  const cls = { success: "bg-success-soft text-success", brand: "bg-primary-soft text-primary", danger: "bg-danger-soft text-danger", warning: "bg-warning-soft text-foreground", neutral: "bg-muted text-foreground" }[tone];
  return (
    <div role="status" className={`flex gap-3 rounded-2xl p-4 ${cls}`}>
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
      <div><p className="font-bold">{title}</p><p className="text-sm">{body}</p></div>
    </div>
  );
}
