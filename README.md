# Office Snack Club 🥘 — *Dish is yours.*

Snack-event management for office teams: create an event, let colleagues join and pay by UPI, verify payments, prepare the food, tell the right people it's ready, and keep the books — in one installable web app.

**Stack:** Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS · shadcn/ui-style components (Radix) · Firebase (Authentication, Cloud Firestore, Cloud Storage, Admin SDK) · Zod + React Hook Form · Vitest · Playwright · Vercel.

## Quick start

```bash
npm install
cp .env.example .env.local      # fill in your Firebase web config + service account
# publish firestore.rules and storage.rules (see the setup guide), then:
npm run dev                      # http://localhost:3000
```

Full instructions: **[OFFICE-SNACK-CLUB-SETUP-GUIDE.md](./OFFICE-SNACK-CLUB-SETUP-GUIDE.md)**.

## What is in the box

| Area | Where |
| --- | --- |
| Firestore + Storage rules, Firebase config | `firestore.rules`, `storage.rules`, `firebase.json`, `.env.example` |
| Business rules (join, pay, verify, lifecycle) | `src/lib/db/ops.ts` |
| Demo seed (clearly flagged sample data) | `scripts/seed.ts`, `src/lib/db/seed-data.ts` |
| Auth, organizations, invitations | `src/features/authentication`, `src/features/organizations` |
| Events, participants, lifecycle | `src/features/events`, `src/app/(dashboard)/events` |
| UPI payments, QR, verification, webhook | `src/lib/payments`, `src/features/payments`, `src/app/api/webhooks/payments` |
| WhatsApp click-to-chat + optional Cloud API | `src/lib/whatsapp` |
| Preparation, expenses, notifications, charts | `src/features/preparation`, `src/features/expenses`, `src/features/notifications` |
| PWA (manifest, service worker, offline page, icons) | `public/`, `src/components/shared/pwa.tsx` |
| Tests | `tests/unit`, `tests/integration`, `tests/e2e` |
| Guides | `docs/` |

## Design decisions worth knowing

* **The server is the authority.** Every sensitive change (join, submit/verify/reject/refund payment, status transitions) runs in `src/lib/db/ops.ts` with the Firebase Admin SDK and checks the caller's role. Firestore rules grant clients **no writes at all**, so a participant cannot mark themselves paid even with a hand-crafted request.
* **A QR scan or screenshot is never proof of payment.** In manual mode a participant submits their UPI transaction reference and an organizer verifies it. The same reference cannot back two payments in one event (unique index), and attempts are logged as duplicate alerts.
* **Automated verification is optional and modular.** `src/lib/payments/provider.ts` defines the provider interface; a signed-webhook reference adapter is included. See `docs/PAYMENTS.md`.
* **WhatsApp:** share buttons open WhatsApp with the message prefilled; the person still taps Send. The Cloud API module is separate and optional (`docs/WHATSAPP-CLOUD-API.md`).
* **Offline:** the service worker caches only static assets and an offline page. It never caches HTML, API responses or mutations, so offline mode can't fake a payment.

## Scripts

`npm run dev` · `build` · `start` · `lint` · `typecheck` · `test` · `test:e2e` · `seed` · `firebase:rules` · `icons` · `check` (typecheck + lint + tests + build)

## Limitations

See the final section of the setup guide.
