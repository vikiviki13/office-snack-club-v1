# Office Snack Club — Setup guide (Firebase edition)

No Docker, no Supabase, no emulator needed. The app talks to a real (free-tier) Firebase project. Vercel does **not** configure Firebase for you; do the Firebase steps first.

## 0. Requirements
Node.js 20.9+ (22 recommended), npm, a Google account for Firebase, and (for deployment) GitHub + Vercel accounts.

## 1. Create the Firebase project
1. console.firebase.google.com → **Add project** (Analytics is optional; skip it).
2. **Build → Authentication → Get started → Sign-in method → Email/Password → Enable.**
3. **Build → Firestore Database → Create database** → *Production mode* → pick a region near you (e.g. `asia-south1`, Mumbai).
4. **Build → Storage → Get started.** (Needed only for dish photos, payment screenshots, receipts and QR images. Firebase may require the pay-as-you-go *Blaze* plan to create the bucket — check the console. Skipping Storage leaves everything else working.)

## 2. Get your Firebase settings
**Web config (public):** Project settings (gear) → General → *Your apps* → **Add app → Web (`</>`)** → register → copy the `firebaseConfig` values.

**Admin credentials (SECRET):** Project settings → **Service accounts** → *Generate new private key* → a JSON file downloads. Never commit it.

## 3. Environment variables
```bash
cp .env.example .env.local
```
Fill in:

| Variable | From |
| --- | --- |
| `NEXT_PUBLIC_FIREBASE_API_KEY`, `…_AUTH_DOMAIN`, `…_PROJECT_ID`, `…_STORAGE_BUCKET`, `…_MESSAGING_SENDER_ID`, `…_APP_ID` | the web config in step 2 |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | the whole downloaded JSON file, collapsed to **one line** (e.g. `node -e "console.log(JSON.stringify(require('./key.json')))"`) |
| *or* `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | the same fields from the JSON (keep `\n` in the key, wrap in double quotes) |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` locally, your domain in production |
| `CRON_SECRET` | 16+ random characters (for the reminder cron) |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Create a Redis database in Upstash and copy its REST URL/token. Required for shared rate limiting; protected endpoints fail closed with `503` if it is unavailable. |

Payment-provider and WhatsApp variables are optional.

## 4. Deploy the security rules (important)
Without this step Firestore stays in its default state and live updates won't work.
* **Console way:** Firestore → **Rules** → paste `firestore.rules` → Publish. Storage → **Rules** → paste `storage.rules` → Publish.
* **CLI way:** `cp .firebaserc.example .firebaserc` (edit the project id), `npx firebase-tools login`, `npm run firebase:rules`.

The rules grant no client writes; all changes go through the server. Details: `docs/FIREBASE.md`.

## 5. Run locally
```bash
npm install
npm run dev
```
Open http://localhost:3000 → **Get started** → register → create your organization → **Settings → Payments** (UPI ID and payee name) → **Events → New event**.

For an existing Firebase project, run `npm run migrate:org-admins` once after deploying this version. The repair script creates missing organization guard documents and promotes the organization creator (or oldest current member if the creator is no longer a member) only where an organization currently has no admin. Review the summary before running against production.

**Make yourself platform super admin (optional):** Firestore → `users` → your document → set `is_super_admin` to `true`.

**Demo data (development projects only):** `ALLOW_DEMO_SEED=true npm run seed` creates a `[DEMO] Acme Office` organization, 25 fake users (`demo-admin@osc.demo`, `demo-user01@osc.demo`… password `DemoPass123!`), four events (the first is the 20-joined / 16-paid Onion Bajji example) and flagged sample payments. Everything is marked *Demo data*, uses `DEMO-` references and a fake UPI ID. Never run it on a production project.

### Quality commands
```bash
npm run typecheck && npm run lint && npm test && npm run build   # or: npm run check
npm run test:e2e   # Playwright (first: npx playwright install). workflow.spec.ts needs E2E_* env vars
```

## 6. Deploy to Vercel
1. Push the project to GitHub (`.env*` is git-ignored).
2. vercel.com → **Add New → Project** → import the repo (Next.js defaults are right).
3. **Environment Variables:** all the `NEXT_PUBLIC_FIREBASE_*` values, `FIREBASE_SERVICE_ACCOUNT_JSON` (one line), `NEXT_PUBLIC_APP_URL=https://your-domain`, `CRON_SECRET`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`. Optional: payment and WhatsApp variables.
4. **Deploy.**
5. Firebase console → Authentication → **Settings → Authorized domains** → add your Vercel/production domain (`localhost` is there by default).
6. Set `NEXT_PUBLIC_APP_URL` to the final domain and redeploy.
7. **Verify:** register on the live site, create an event, open `/e/<token>` in a private window, check `/manifest.json` and Chrome DevTools → Application → Service Workers.
8. Cron: `vercel.json` schedules `/api/cron/deadline-reminders` daily (Hobby allows daily). It needs `CRON_SECRET`.
9. Webhook URL (automated verification only): `https://your-domain/api/webhooks/payments` — see `docs/PAYMENTS.md`.

You can host somewhere other than Vercel (any Node host for Next.js) — only the environment variables matter.

## 7. Install as an app (PWA)
**Android (Chrome/Edge):** tap **Install app** in the header (or browser menu → *Install app*).
**iPhone/iPad:** iOS has no automatic prompt. Open the site in **Safari** → **Share** → **Add to Home Screen** → **Add** (the in-app button shows these steps).
The installed app opens standalone, shows an offline page without a connection, and offers an *Update* prompt. Payments and changes always need a live connection.

## 8. Roles
| Role | Can |
| --- | --- |
| Super admin | See all organizations (Platform page); everything below |
| Org admin | Everything an organizer can, plus roles, member removal, inviting admins/organizers |
| Organizer | Create/edit events, verify payments, preparation, expenses, notifications, payment settings, invite participants |
| Participant | See published events, join/leave, pay, see own payments and notifications |

Enforced on the server for every action, not only by hiding buttons.

## 9. Integrations needing extra credentials
* **Automated UPI verification** — payment provider + webhook secret (`docs/PAYMENTS.md`). Manual mode works without it.
* **WhatsApp Business Cloud API** — Meta token, phone number id, approved templates (`docs/WHATSAPP-CLOUD-API.md`). Click-to-chat works without it.

## 10. What was verified
**Executed while packaging:** TypeScript, ESLint, 78 Vitest tests, production `next build`, and a production-server smoke test (public pages, login redirects, session endpoint rejecting a bad token, manifest/service worker, security headers, webhook 404 in manual mode, cron 401 without secret).

The 78 tests include 30+ business-rule tests that run the real server logic (`src/lib/db/ops.ts`) against an **in-memory fake of Firestore**: organizations and invitations (hashed, single-use, email-locked, expiring), event codes, lifecycle rules, joining (duplicates, capacity, deadline, invite links, rejoin), payment submission, **duplicate transaction blocking and alerts**, verify/reject/refund permissions, self-verification block, **organization isolation**, collection close/reopen, preparation stages, **snack-ready sent only to paid people**, webhook application and idempotency, deadline reminders, the demo seed, and the 20-joined/16-paid = ₹480 example. Static tests check the rules files, secret handling and PWA readiness.

**Not executed — please check on your project:**
* Anything against a real Firebase project: sign-in/registration emails, the session-cookie flow, Firestore reads/writes through the real SDK, Storage uploads and signed URLs, live-update listeners.
* **`firestore.rules` and `storage.rules` were reviewed but not run** (the Firebase emulator needs Java and a download that wasn't available). Publish them and confirm in the console's **Rules Playground** that a signed-in user cannot read another organization's payments. If a live-update listener is denied the pages still work; they just don't auto-refresh.
* Playwright tests (specs included; no browser was available), a real UPI payment, a provider webhook, WhatsApp delivery, installation on real phones.
* The fake Firestore mimics only the calls this app uses (equality queries, batches, transactions). Real Firestore may differ in edge cases such as transaction retries.

## 11. Known limitations
* UPI references are matched by a human unless you add a merchant provider; personal-VPA QR codes may ignore the transaction reference.
* WhatsApp sharing is click-to-chat; automation needs the Cloud API and approved templates.
* Email verification is requested at sign-up but not enforced. Password reset uses Firebase's default email and hosted reset page (customize in Authentication → Templates).
* Session cookies last 5 days; session verification checks Firebase revocation status.
* Shared rate limiting requires a configured Upstash Redis REST database; protected operations fail closed if it is missing or unavailable.
* Event times use the organization's fixed time zone (default Asia/Kolkata); no UI to change it yet.
* Notifications are in-app only (no push/email); live updates use Firestore listeners.
* Single currency per event; no partial payments or splitting.
* Uploads go through the server with a 4 MB limit; no image resizing.
