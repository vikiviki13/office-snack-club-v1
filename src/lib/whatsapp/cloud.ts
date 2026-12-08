import "server-only";

/**
 * Optional WhatsApp Business Cloud API module (automated messaging).
 * Not wired into the UI by default: free-form text can only be sent inside a 24h customer-service window;
 * outside it Meta requires pre-approved message templates. See docs/WHATSAPP-CLOUD-API.md.
 */
export function isWhatsAppCloudConfigured(): boolean {
  return Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
}

export async function sendWhatsAppText(toE164Digits: string, body: string): Promise<{ ok: boolean; error?: string }> {
  if (!isWhatsAppCloudConfigured()) return { ok: false, error: "WhatsApp Cloud API is not configured" };
  if (!/^[0-9]{8,15}$/.test(toE164Digits)) return { ok: false, error: "Invalid phone number" };
  const res = await fetch(`https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: toE164Digits, type: "text", text: { body } }),
  });
  if (!res.ok) return { ok: false, error: `WhatsApp API responded ${res.status}` };
  return { ok: true };
}
