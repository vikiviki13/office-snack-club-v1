import { NextResponse } from "next/server";
import { getProvider } from "@/lib/payments/provider";
import { rateLimit } from "@/lib/utils/rate-limit";
import { C, db, nowIso } from "@/lib/db/core";
import { applyProviderPayment } from "@/lib/db/ops";

export const runtime = "nodejs";

/**
 * Signed payment webhook. Order matters:
 * 1) read the RAW body  2) verify the signature  3) record the provider event id once (idempotent)  4) validate and apply.
 * Payment status changes only here after a verified success event, or by an organizer in the app.
 */
export async function POST(request: Request) {
  const provider = getProvider();
  if (provider.mode !== "automated") return NextResponse.json({ error: "Automated verification is not enabled" }, { status: 404 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  if (!rateLimit(`webhook:${ip}`, 120, 60_000).ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });

  const raw = await request.text();
  if (raw.length > 20_000) return NextResponse.json({ error: "too_large" }, { status: 413 });
  const result = provider.verifyWebhook(raw, request.headers);
  if (!result.valid) return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  if (!result.event) return NextResponse.json({ error: result.error ?? "bad_payload" }, { status: 400 });

  const ev = result.event;
  const docRef = db().collection(C.webhookEvents).doc(`${provider.name}_${ev.id}`);
  try {
    await docRef.create({ provider: provider.name, provider_event_id: ev.id, signature_valid: true, payload: ev, outcome: "received", received_at: nowIso() });
  } catch (e) {
    // create() fails with ALREADY_EXISTS when the provider retries: acknowledge so it stops retrying
    if ((e as { code?: number }).code === 6) return NextResponse.json({ ok: true, duplicate: true });
    return NextResponse.json({ error: "storage_failed" }, { status: 500 });
  }
  try {
    const r = await applyProviderPayment(ev.id, ev.reference, ev.amount, ev.currency, provider.name, ev.transaction_id);
    const outcome = r.ok ? "applied" : (r.error ?? "rejected");
    await docRef.update({ outcome });
    // Business rejections (unknown reference, amount mismatch) get 200 so the provider doesn't retry forever; they are visible in webhook_events.
    return NextResponse.json({ ok: r.ok, outcome });
  } catch {
    await docRef.update({ outcome: "error" });
    return NextResponse.json({ error: "processing_failed" }, { status: 500 });
  }
}
