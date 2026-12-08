import { verifyHmacSignature, webhookEventSchema, type WebhookEvent } from "./webhook";

export interface PaymentProvider {
  name: string;
  /** manual = organizer verifies; automated = provider webhook verifies */
  mode: "manual" | "automated";
  verifyWebhook(rawBody: string, headers: Headers): { valid: boolean; event?: WebhookEvent; error?: string };
}

const manualProvider: PaymentProvider = {
  name: "manual",
  mode: "manual",
  verifyWebhook: () => ({ valid: false, error: "Manual mode does not accept webhooks" }),
};

/**
 * Reference adapter: any gateway (or a small bridge you write) that POSTs the normalised JSON
 * and signs the raw body with HMAC-SHA256 in `x-signature`. Add real gateways by implementing PaymentProvider
 * and registering it below — nothing else in the app changes.
 */
const genericHmacProvider: PaymentProvider = {
  name: "generic-hmac",
  mode: "automated",
  verifyWebhook(rawBody, headers) {
    const secret = process.env.PAYMENT_WEBHOOK_SECRET ?? "";
    if (!verifyHmacSignature(rawBody, headers.get("x-signature"), secret)) return { valid: false, error: "bad_signature" };
    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      return { valid: false, error: "bad_json" };
    }
    const parsed = webhookEventSchema.safeParse(json);
    if (!parsed.success) return { valid: true, error: "bad_payload" };
    return { valid: true, event: parsed.data };
  },
};

const registry: Record<string, PaymentProvider> = {
  manual: manualProvider,
  "generic-hmac": genericHmacProvider,
};

export function getProvider(name = process.env.PAYMENT_PROVIDER || "manual"): PaymentProvider {
  return registry[name] ?? manualProvider;
}
