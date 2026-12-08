"use client";

import QRCode from "qrcode";
import { Download, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { buttonVariants } from "@/components/ui/button";

/** Renders a UPI intent as a QR code. A QR/redirect only starts a payment; it is never proof that one happened. */
export function QrPayment({ uri, fileName }: { uri: string; fileName: string }) {
  const [src, setSrc] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    QRCode.toDataURL(uri, { width: 480, margin: 2, errorCorrectionLevel: "M", color: { dark: "#0F172A", light: "#FFFFFF" } }).then(setSrc).catch(() => setFailed(true));
  }, [uri]);

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex size-64 items-center justify-center rounded-2xl border border-border bg-white p-2">
        {src ? <img src={src} alt="UPI payment QR code" width={240} height={240} /> : <span className="text-sm text-neutral-500">{failed ? "Could not draw the QR" : "Preparing QR…"}</span>}
      </div>
      <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
        <a href={uri} className={buttonVariants({ size: "lg" })}><Smartphone /> Pay with UPI app</a>
        {src ? <a href={src} download={`${fileName}.png`} className={buttonVariants({ variant: "outline", size: "lg" })}><Download /> Download QR</a> : null}
      </div>
      <p className="max-w-xs text-center text-xs text-muted-foreground">On a phone, the button opens your UPI app. On a computer, scan the QR with your phone. Scanning does not confirm your payment.</p>
    </div>
  );
}
