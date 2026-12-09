import { NextResponse } from "next/server";
import { getProvider } from "@/lib/payments/provider";
import { clientIp, rateLimit } from "@/lib/utils/rate-limit";
import { applyProviderPayment, bindProviderWebhookPayment, claimProviderWebhook, findProviderPayment, finishProviderWebhook } from "@/lib/db/ops";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const provider = getProvider();
  if (provider.mode !== "automated") return NextResponse.json({ error: "Automated verification is not enabled" }, { status: 404 });
  const limit = await rateLimit(`webhook:${clientIp(request.headers)}`, 120, 60_000);
  if (!limit.ok) return NextResponse.json({ error: limit.unavailable ? "rate_limit_unavailable" : "rate_limited" }, { status: limit.unavailable ? 503 : 429, headers: { "Retry-After": String(limit.retryAfterSec) } });

  let raw: string;
  try { raw = await request.text(); } catch { return NextResponse.json({ error: "bad_request" }, { status: 400 }); }
  if (raw.length > 20_000) return NextResponse.json({ error: "too_large" }, { status: 413 });
  const verified = provider.verifyWebhook(raw, request.headers);
  if (!verified.valid) return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  if (!verified.event) return NextResponse.json({ error: "bad_payload" }, { status: 400 });

  const event = verified.event;
  try {
    const claim = await claimProviderWebhook(provider.name, event, null);
    if (claim === "processed") return NextResponse.json({ ok: true, duplicate: true, outcome: "processed" });
    if (claim === "busy") return NextResponse.json({ error: "processing_in_progress" }, { status: 503, headers: { "Retry-After": "30" } });
    if (claim === "conflict") return NextResponse.json({ error: "event_id_conflict" }, { status: 409 });

    try {
      const paymentId = await findProviderPayment(event.reference, provider.name);
      await bindProviderWebhookPayment(provider.name, event.id, paymentId);
      const result = await applyProviderPayment(event.id, paymentId, event.reference, event.amount, event.currency, provider.name, event.transaction_id);
      if (!result.ok) {
        await finishProviderWebhook(provider.name, event.id, { ok: false, error: result.error ?? "payment_rejected" });
        return NextResponse.json({ error: result.error ?? "payment_rejected" }, { status: 422 });
      }
      await finishProviderWebhook(provider.name, event.id, { ok: true });
      return NextResponse.json({ ok: true, duplicate: Boolean(result.duplicate), outcome: "processed" });
    } catch {
      // A failed finish leaves the lease to expire, after which a provider retry can claim the event again.
      try { await finishProviderWebhook(provider.name, event.id, { ok: false, error: "transient_processing_failure" }); } catch { /* the next retry recovers the expired processing lease */ }
      return NextResponse.json({ error: "processing_failed" }, { status: 500 });
    }
  } catch {
    // Do not log bodies, signatures, references, or provider transaction identifiers.
    return NextResponse.json({ error: "storage_failed" }, { status: 500 });
  }
}
