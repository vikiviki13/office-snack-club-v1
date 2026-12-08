import { createHmac, timingSafeEqual } from "crypto";
import { z } from "zod";

/** Constant-time check of a hex HMAC-SHA256 signature over the RAW request body. Accepts an optional "sha256=" prefix. */
export function verifyHmacSignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature || !secret) return false;
  const given = signature.replace(/^sha256=/i, "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(given)) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  return timingSafeEqual(Buffer.from(given, "hex"), Buffer.from(expected, "hex"));
}

export function signPayload(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

/** Normalised event shape. Provider adapters map their own payloads into this. */
export const webhookEventSchema = z.object({
  id: z.string().min(1).max(100),
  type: z.literal("payment.succeeded"),
  reference: z.string().min(3).max(60),
  amount: z.coerce.number().positive(),
  currency: z.string().length(3),
  transaction_id: z.string().min(6).max(64),
});
export type WebhookEvent = z.infer<typeof webhookEventSchema>;
