# WhatsApp

## Default: click-to-chat (no setup)
Buttons across the app open `https://wa.me/<phone>?text=<encoded message>`. WhatsApp opens with the message ready; the person taps **Send**. Nothing is sent automatically. Messages: invitation, payment request, payment reminder, snack-ready, cancellation and summary (`src/lib/whatsapp/links.ts`). The snack-ready list only shows participants with a **verified payment** and a saved phone number.

## Optional: WhatsApp Business Cloud API
`src/lib/whatsapp/cloud.ts` sends text through Meta's Graph API using `WHATSAPP_ACCESS_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` (`WHATSAPP_BUSINESS_ACCOUNT_ID` is for template management). It is **not** wired to any button, because Meta only allows free-form text inside a 24-hour customer-service window; for business-initiated messages (reminders, snack-ready) you must register and get approval for **message templates** and send them with `type: "template"`. To automate: create templates in Meta Business Manager, extend `sendWhatsAppText` into `sendWhatsAppTemplate`, and call it from a server action or cron route for the recipient list already produced by the preparation page. Costs and approval depend on Meta's policies.
