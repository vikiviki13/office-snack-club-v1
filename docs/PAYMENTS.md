# Payment integration guide

## Modes

**Manual (default, no credentials needed).** Each participant gets a payment record with a unique reference such as `OSC-2026-001-ARUN`, a UPI QR and a `upi://pay` button built from your UPI ID. After paying they enter the UPI transaction reference (UTR) shown in their UPI app and optionally upload a screenshot. The organizer opens *Event → Payments*, compares the reference with their bank/UPI app and presses **Verify as paid** (or **Reject** with a reason).

Rules enforced on the server (`src/lib/db/ops.ts`, using the Firebase Admin SDK; Firestore rules deny all client writes):
* Only organizers/admins of that organization can verify, reject or refund (`verifyPayment`, `rejectPayment`, `refundPayment`).
* You cannot verify your own payment unless you are an admin.
* A manual transaction reference can be used once per event. Its lock key is hashed, and duplicate alerts never store the submitted transaction reference.
* Screenshots are stored in a private bucket and only support the organizer's check; they never change status.
* When an organizer closes collection, unpaid and unsubmitted requests become *Expired*. Expired payments cannot be manually or automatically marked paid.

> Personal UPI apps (Google Pay, PhonePe…) do not give third-party apps access to your bank statement, and this project does not scrape apps, read SMS or ask for banking credentials. Personal-VPA QR codes also may ignore the `tr` reference, which is why the organizer match step exists.

## Automated verification (optional)

Requires a payment provider that offers merchant UPI collection and signed webhooks (this usually needs a business account and provider approval).

1. Set `PAYMENT_PROVIDER=generic-hmac`, `PAYMENT_WEBHOOK_SECRET=<long random string>` (and `PAYMENT_PROVIDER_SECRET` if your adapter needs an API key) in Vercel/`.env.local`, plus the Firebase Admin credentials.
2. Point the provider's webhook at `https://YOUR-DOMAIN/api/webhooks/payments`.
3. The route reads the raw body and verifies `x-signature` (hex HMAC-SHA256 of the raw body, optional `sha256=` prefix) in constant time before storing anything. It records a normalized event (never the raw body or signature) with provider, event type, payment ID, received time, processing status, attempt count and timestamps in `webhook_events`.
4. Events are claimed in a Firestore transaction. Duplicate event IDs with different contents are rejected; concurrent requests receive `503` with `Retry-After`; failed or expired processing claims can be retried. Payment application atomically validates organization/event/provider association, amount, currency, payment state and provider transaction uniqueness before marking the payment *Paid*.

Normalised payload the generic adapter accepts:

```json
{ "id": "evt_123", "type": "payment.succeeded", "reference": "OSC-2026-001-ARUN", "amount": 30, "currency": "INR", "transaction_id": "402188773311" }
```

### Adding a real gateway
Implement `PaymentProvider` in `src/lib/payments/provider.ts` (`verifyWebhook` maps the gateway's signature scheme and payload to the normalised event above), register it in `registry`, set `PAYMENT_PROVIDER` to its name. For server-side order creation, add `createOrder` to your adapter and store the id in `payments.provider_order_id`. The rest of the app (statuses, dashboards, notifications) does not change.

Responses: invalid signature → 401; invalid payload → 400; processed duplicate → 200 (`duplicate: true`); conflicting event ID → 409; in-progress duplicate → 503; payment validation failure → 422; transient processing/storage failure → 500. Failed events retain a safe error code and can be retried. Amount and currency mismatches do not mutate the payment.

Manual verification and provider confirmation use different audit actions and fields (`verification_source`). Refunds are recorded as manual bookkeeping; this app does not call a payment provider to move money. Firestore has no SQL migrations or SQL constraints in this repository; state transitions and transaction locks are enforced by server-side Admin SDK transactions, while Firestore rules deny client writes.
