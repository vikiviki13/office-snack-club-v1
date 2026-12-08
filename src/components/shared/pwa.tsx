"use client";

import { Download, RefreshCw, Share, WifiOff, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** Registers the service worker, shows an offline banner and an update prompt. Mounted once in the root layout. */
export function PwaBoot() {
  const [offline, setOffline] = useState(false);
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    setOffline(!navigator.onLine);
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").then((reg) => {
        if (reg.waiting) setWaiting(reg.waiting);
        reg.addEventListener("updatefound", () => {
          const w = reg.installing;
          w?.addEventListener("statechange", () => {
            if (w.state === "installed" && navigator.serviceWorker.controller) setWaiting(w);
          });
        });
      }).catch(() => undefined);
      let reloaded = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!reloaded) { reloaded = true; window.location.reload(); }
      });
    }
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);

  return (
    <>
      {offline ? (
        <div role="status" className="pt-safe fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-2 bg-warning px-3 py-2 text-center text-sm font-semibold text-black">
          <WifiOff className="size-4" aria-hidden /> You are offline. Payments and changes need a connection.
        </div>
      ) : null}
      {waiting ? (
        <div role="status" className="fixed inset-x-3 bottom-20 z-50 flex items-center justify-between gap-3 rounded-xl bg-secondary p-3 text-sm text-secondary-foreground shadow-lg md:bottom-4 md:left-auto md:max-w-sm">
          <span>A new version is ready.</span>
          <Button size="sm" onClick={() => waiting.postMessage({ type: "SKIP_WAITING" })}><RefreshCw /> Update</Button>
        </div>
      ) : null}
    </>
  );
}

export function InstallApp({ variant = "outline" }: { variant?: "outline" | "default" | "ghost" }) {
  const [evt, setEvt] = useState<BeforeInstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [guide, setGuide] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setInstalled(standalone);
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent) && !standalone);
    const h = (e: Event) => { e.preventDefault(); setEvt(e as BeforeInstallPromptEvent); };
    window.addEventListener("beforeinstallprompt", h);
    window.addEventListener("appinstalled", () => setInstalled(true));
    return () => window.removeEventListener("beforeinstallprompt", h);
  }, []);

  if (installed) return null;
  if (evt) {
    return (
      <Button variant={variant} onClick={async () => { await evt.prompt(); await evt.userChoice; setEvt(null); }}>
        <Download /> Install app
      </Button>
    );
  }
  if (ios) {
    return (
      <>
        <Button variant={variant} onClick={() => setGuide(true)}><Download /> Install app</Button>
        {guide ? (
          <div role="dialog" aria-modal="true" aria-label="Install on iPhone" className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center">
            <div className="w-full max-w-sm rounded-2xl bg-surface p-5 shadow-xl">
              <div className="flex items-start justify-between">
                <h2 className="text-lg font-bold">Install on iPhone or iPad</h2>
                <Button variant="ghost" size="icon" aria-label="Close" onClick={() => setGuide(false)}><X /></Button>
              </div>
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
                <li>Open this page in <strong>Safari</strong>.</li>
                <li>Tap the <strong>Share</strong> icon <Share className="inline size-4 align-text-bottom" aria-hidden />.</li>
                <li>Choose <strong>Add to Home Screen</strong>.</li>
                <li>Tap <strong>Add</strong>.</li>
              </ol>
              <p className="mt-3 text-xs text-muted-foreground">iOS has no automatic install prompt, so this one-time manual step is needed.</p>
            </div>
          </div>
        ) : null}
      </>
    );
  }
  return null;
}
