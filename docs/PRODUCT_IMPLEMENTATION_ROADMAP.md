# Product Implementation Roadmap — Office Snack Club

> **Inspection Date:** 2026-12-09  
> **Scope:** Full code-level audit of `d:\Projects\office-snack-club-v1` (Next.js 15 App Router, React 19, Firebase Auth, Firestore, Firebase Storage, Vercel Cron, Vitest, Playwright).  
> **Status:** Planning & Audit Only — No application code was modified during this phase.

---

## 1. Executive Summary

Office Snack Club is a well-structured Next.js 15 + Firebase application with a clear server-only write model (`src/lib/db/ops.ts` via Firebase Admin SDK) and locked-down Firestore/Storage rules (`firestore.rules`, `storage.rules`). However, **the codebase contains critical post-migration defects** (most notably Zod `.uuid()` checks rejecting Firestore's 20-character hex IDs and Firebase UIDs), **broken scheduled/notification workflows** (cron vs. 1-hour reminder window), **scalability bottlenecks** (unbounded `listWhere` scans, N+1 queries, and transaction write limits), and **currency/UI discrepancies** that must be resolved before production rollout.

> [!NOTE]
> `node_modules` is not currently installed in this workspace, so `npm run typecheck`, `npm run lint`, and `npm test` could not execute locally (`tsc` and `vitest` binaries unavailable). All findings below are verified directly against the current source files.

---

## 2. Current Feature Verification (Source-Verified)

### 2.1 Implemented & Working Features (Subject to Findings)
- **Authentication & Session Management:** Email/password sign-in, registration, and password reset via Firebase Client Auth (`src/features/authentication/forms.tsx`), exchanged for an `httpOnly` session cookie (`osc_session`) via `POST /api/auth/session` (`src/app/api/auth/session/route.ts`).
- **Multi-Organization & Onboarding:** Organization creation (`createOrganization`), org switching via `osc_org` cookie (`switchOrganizationAction`), role-scoped invitations with SHA-256 hashed single-use tokens (`createInvitation`, `acceptInvitation`), and member management (`src/app/(dashboard)/members/page.tsx`).
- **Event Lifecycle Management:** Draft creation, editing, duplication, deletion of drafts, state machine transitions (`draft` -> `published` -> `open_for_joining` -> `collection_closing` -> `collection_closed` -> `preparation_started` -> `snacks_ready` -> `completed` / `cancelled`), and public share-token pages (`src/app/(public)/e/[token]/page.tsx`).
- **Participant Management:** Joining/leaving events, capacity enforcement, CSV export (`GET /api/events/[id]/export`), bulk removal of unpaid participants, and WhatsApp click-to-chat reminder links (`src/lib/whatsapp/links.ts`).
- **Payment Workflow (Manual UPI & Webhook Scaffold):** Per-participant payment records (`OSC-YYYY-NNN-NAME`), dynamic UPI QR generation (`src/components/payments/qr-payment.tsx`), transaction reference locking (`txn_locks`), manual verification/rejection/refund (`src/lib/db/ops.ts`), and HMAC-SHA256 webhook endpoint (`POST /api/webhooks/payments`).
- **Preparation & Expenses:** Preparation stage progression, ingredient/task checklist, portion calculator, complimentary portion tracking, expense recording with private receipt uploads, and event financial balance (`src/lib/stats.ts`).
- **Notifications & Real-Time UI:** In-app notification creation on lifecycle/payment events, mark-read actions, and client-side `RealtimeRefresh` (`src/components/shared/realtime-refresh.tsx`) using Firestore `onSnapshot`.
- **PWA & Security Headers:** Service worker (`public/sw.js`), manifest (`public/manifest.json`), offline fallback (`public/offline.html`), and CSP/HSTS/X-Frame-Options headers (`next.config.ts`).

### 2.2 Partially Implemented / Disconnected Features
- **Custom QR Image Upload (`qr_image_path`):** `PaymentSettingsForm` (`src/features/payments/settings-form.tsx`) and `savePaymentSettingsAction` upload custom QR images to `payment-qr/{orgId}`, but `src/app/(dashboard)/pay/[id]/page.tsx` never reads or displays `settings.qr_image_path`.
- **WhatsApp Business Cloud API (`src/lib/whatsapp/cloud.ts`):** `sendWhatsAppText()` is implemented but not wired into any server action, cron job, or UI trigger.
- **Automated Payment Providers (`src/lib/payments/provider.ts`):** Only `manual` and `generic-hmac` reference adapter exist; no concrete gateway adapter (e.g., Razorpay/Cashfree) is implemented.
- **Dish Catalog (`dish_categories`, `saved_dishes`):** Collection constants exist in `src/lib/db/core.ts` (`C.dishCategories`, `C.savedDishes`) with no schema, queries, or UI.

### 2.3 Missing Features
- **Organization Settings Management:** No UI or server action to edit organization name, slug, or timezone after creation.
- **Bulk Payment Verification:** Organizers must verify/reject payments one by one on `/events/[id]/payments`.
- **Storage Cleanup:** Deleting expenses or replacing dish photos / QR images leaves orphaned files in Firebase Storage.
- **Pagination & Search:** `/events`, `/notifications`, `/payments`, and `/reports` use fixed slices or full-collection loads without cursor pagination.
- **Email Verification Enforcement / Resend UX:** `RegisterForm` fires `sendEmailVerification` best-effort with no verification status banner or resend button.

---

## 3. Comprehensive Findings Register

### Critical (P0) — Broken Workflows & Data Integrity

#### F-01: Zod `.uuid()` validation rejects all Firestore IDs and Firebase UIDs
- **Module:** Validation / Payments / Expenses / Preparation
- **Existing implementation:** `submitPaymentSchema` (`payment_id`), `rejectSchema` (`payment_id`), `expenseSchema` (`event_id`, `paid_by`), and `taskSchema` (`event_id`) in `src/lib/validations/index.ts` validate IDs with `z.string().uuid()`.
- **Problem:** Firestore document IDs generated by `newId()` in `src/lib/db/core.ts` are 20-character hex strings (`randomBytes(10).toString("hex")`), demo IDs are slug strings (`demo-event-1`, `demo-pay-1-1`), and Firebase Auth UIDs are ~28-character opaque strings. None of these are UUIDs. Additionally, `submitPaymentAction` maps any schema failure to `fieldErrors.txn_ref`, hiding the real error.
- **Business impact:** Participants cannot submit UPI payment references (`submitPaymentAction` always fails); organizers cannot reject payments (`rejectPaymentAction`), add expenses (`addExpenseAction`), or add prep tasks (`addTaskAction`). Core product workflows are completely broken in production.
- **Recommended solution:** Replace `z.string().uuid()` with a shared `firestoreIdSchema` (`z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/)`) in `src/lib/validations/index.ts`, fix error field mapping in `submitPaymentAction`, and update `tests/unit/validations.test.ts` to test real `newId()` and Firebase UID formats.
- **Files affected:** `src/lib/validations/index.ts`, `src/features/payments/actions.ts`, `tests/unit/validations.test.ts`
- **Dependencies:** None (immediate fix)
- **Priority:** `P0 - Critical`

#### F-02: Swapped arguments in WhatsApp payment request link
- **Module:** Payments / WhatsApp Sharing
- **Existing implementation:** `src/app/(dashboard)/pay/[id]/page.tsx` line 88 calls `paymentRequestMessage(ev, payer.split(" ")[0], pageUrl, pay.reference)`.
- **Problem:** The signature in `src/lib/whatsapp/links.ts` line 39 is `paymentRequestMessage(e, name, reference, link)`. Passing `pageUrl` as `reference` and `pay.reference` as `link` produces a malformed WhatsApp message with the URL in the reference field and the reference code as the clickable link.
- **Business impact:** Users sharing payment requests via WhatsApp send broken links and confusing references.
- **Recommended solution:** Swap the 3rd and 4th arguments to `paymentRequestMessage(ev, payer.split(" ")[0], pay.reference, pageUrl)` and add a unit test covering this call pattern.
- **Files affected:** `src/app/(dashboard)/pay/[id]/page.tsx`, `tests/unit/whatsapp.test.ts`
- **Dependencies:** None
- **Priority:** `P0 - Critical`

#### F-03: Daily cron schedule mismatches 1-hour reminder window
- **Module:** Notifications / Cron (`deadline-reminders`)
- **Existing implementation:** `vercel.json` schedules `/api/cron/deadline-reminders` once daily at `30 10 * * *` (10:30 UTC). `sendDeadlineReminders()` in `src/lib/db/ops.ts` line 397 skips any event unless `collection_deadline` is between `now` and `now + 3600_000` (1 hour).
- **Problem:** Any event whose collection deadline is not between 10:30 UTC and 11:30 UTC will never match the 1-hour window when the cron runs, so no deadline reminders are ever sent for ~23 hours of the day.
- **Business impact:** Unpaid participants miss deadline reminders, reducing payment completion rates.
- **Recommended solution:** Either widen the lookahead window in `sendDeadlineReminders()` to 24 hours (with idempotency via `reminder.deadline` activity log, or a dedicated `deadline_reminder_sent_at` field on `events`) or run the cron more frequently (e.g. every 15–30 minutes if on Vercel Pro, or 24h window on Hobby). Add unit/integration tests for `sendDeadlineReminders()`.
- **Files affected:** `src/lib/db/ops.ts`, `vercel.json`, `tests/integration/domain.test.ts`
- **Dependencies:** None
- **Priority:** `P0 - Critical`

---

### High (P1) — Security, Financial Accuracy, & Scalability

#### F-04: Multi-currency summation and hardcoded `₹` formatting on Dashboard and Reports
- **Module:** Dashboard / Reports / Financial Calculations
- **Existing implementation:** `ManagerDashboard` (`src/app/(dashboard)/dashboard/page.tsx`) sums `r.collected` across events without checking `event.currency` and passes `prefix="₹"` to `BarCard`. `ReportsPage` (`src/app/(dashboard)/reports/page.tsx`) calls `formatMoney(r.collected)` without passing `r.event.currency` (defaulting to `INR`).
- **Problem:** Organizations running events in `USD`, `EUR`, `GBP`, or `AED` see amounts formatted as `₹` and summed together across different currencies.
- **Business impact:** Misleading financial reporting and inaccurate collection/expense totals for non-INR events.
- **Recommended solution:** Pass `r.event.currency` to `formatMoney()` in `ReportsPage`. Group dashboard KPIs and charts by currency (or display per-currency totals / org default currency) instead of hardcoding `₹`.
- **Files affected:** `src/app/(dashboard)/dashboard/page.tsx`, `src/app/(dashboard)/reports/page.tsx`
- **Dependencies:** Organization default currency setting (optional enhancement)
- **Priority:** `P1 - High`

#### F-05: Empty `firestore.indexes.json` with compound Firestore queries
- **Module:** Database / Deployment Configuration
- **Existing implementation:** `firestore.indexes.json` is `{ "indexes": [], "fieldOverrides": [] }`. Meanwhile, `queries.ts` and `ops.ts` run multi-field `where` queries (`events`+`status`, `user_id`+`org_id`, `user_id`+`read_at`, `event_id`+`action`, `event_id`+`status`).
- **Problem:** While Firestore supports some single-field index intersections for equality filters, adding `.orderBy()` or range queries (needed for pagination/scalability) will fail with `FAILED_PRECONDITION` in production unless composite indexes are declared and deployed.
- **Business impact:** Production queries fail or force full in-memory scans.
- **Recommended solution:** Define explicit composite indexes in `firestore.indexes.json` for all multi-field and ordered queries (`events(org_id, event_date)`, `payments(org_id, created_at)`, `payments(user_id, org_id, created_at)`, `notifications(user_id, created_at)`, `activity_logs(org_id, created_at)`, `activity_logs(event_id, created_at)`).
- **Files affected:** `firestore.indexes.json`, `src/lib/db/queries.ts`
- **Dependencies:** Query refactoring (`F-09`)
- **Priority:** `P1 - High`

#### F-06: Unbounded `listWhere` queries and N+1 Firestore reads
- **Module:** Database / Performance
- **Existing implementation:** `listWhere()` in `src/lib/db/core.ts` fetches all matching documents without `.limit()` or `.orderBy()`. `loadOrgStats()` fetches all `events`, `participants`, `payments`, and `expenses` for an org into memory. `listParticipantRows()`, `listMemberships()`, `listMembers()`, `listMyPayments()`, and `listAllOrganizations()` perform per-item `getById()` calls (N+1).
- **Problem:** Latency, memory usage, and Firestore read costs scale linearly with total historical org data.
- **Business impact:** Slow page loads on `/dashboard`, `/reports`, `/events/[id]/participants`, and `/admin` as organizations grow; high Firestore billing.
- **Recommended solution:** Add `.orderBy()` and `.limit()` support to `core.ts`/`queries.ts`, batch-fetch users/events using `db().getAll(...refs)` (chunked by 100), and scope `loadOrgStats` to the selected `events` IDs (`in` queries in chunks of 30) or maintain incremental summary counters on event documents.
- **Files affected:** `src/lib/db/core.ts`, `src/lib/db/queries.ts`
- **Dependencies:** `F-05` (`firestore.indexes.json`)
- **Priority:** `P1 - High`

#### F-07: Firestore 500-write limit in `transition()` and `markAllReadAction()`
- **Module:** Database / Event Lifecycle / Notifications
- **Existing implementation:** `transition()` in `src/lib/db/ops.ts` updates the event, expires/reopens payments, writes an activity log, and creates one notification per member/participant inside a single `db().runTransaction(...)`. `markAllReadAction()` in `src/features/notifications/actions.ts` uses a single `db().batch()`.
- **Problem:** Firestore transactions and batches have a hard limit of 500 document writes. An organization or event with >~450 members/participants will throw an error on event publish, close, or `markAllReadAction`.
- **Business impact:** Event state transitions and notification clearing fail for larger organizations.
- **Recommended solution:** Keep atomic state transitions (event + payments + activity) in the transaction/batch (chunked if >400), and fan out `notifications` in chunked batches (400 writes per batch) outside the critical transaction, or chunk `markAllReadAction` in groups of 400.
- **Files affected:** `src/lib/db/ops.ts`, `src/features/notifications/actions.ts`
- **Dependencies:** None
- **Priority:** `P1 - High`

#### F-08: In-memory rate limiter ineffective in serverless production
- **Module:** Security / Rate Limiting
- **Existing implementation:** `rateLimit()` in `src/lib/utils/rate-limit.ts` uses a process-local `Map` (`buckets`).
- **Problem:** On Vercel serverless functions, each instance has its own memory and cold starts reset the map. Attackers can bypass rate limits on `/api/auth/session`, `/api/webhooks/payments`, `createInvitationAction`, and `submitPaymentAction`.
- **Business impact:** Weak brute-force and abuse protection in production.
- **Recommended solution:** Back `rateLimit` with Upstash Redis (or Firestore/Vercel KV) when configured, falling back to in-memory only for local development.
- **Files affected:** `src/lib/utils/rate-limit.ts`, `.env.example`
- **Dependencies:** Infrastructure env vars
- **Priority:** `P1 - High`

#### F-09: `permissions.ts` capability matrix drifts from `ops.ts` & allows organizers to alter org payment settings
- **Module:** Authorization / Permissions
- **Existing implementation:** `src/lib/permissions.ts` defines `payment.configure` for both `admin` and `organizer`, and `org.settings` for `admin` only. `settings/page.tsx` and `savePaymentSettingsAction` use `requireManager()` (allowing both `admin` and `organizer`), while `ops.ts` uses `assertManager(orgId, actor, adminOnly)` without referencing `permissions.ts`.
- **Problem:** Any `organizer` can overwrite the organization's UPI ID and payee name, redirecting all future member payments to a different VPA.
- **Business impact:** Financial/fraud risk if a lower-privileged organizer modifies org-wide payment destination.
- **Recommended solution:** Restrict `payment.configure` (`savePaymentSettingsAction` and Payment Settings card) to `admin` (or explicitly document and audit-log every UPI change with notifications to all admins). Unify capability checks between `permissions.ts` and `ops.ts`.
- **Files affected:** `src/lib/permissions.ts`, `src/features/payments/actions.ts`, `src/app/(dashboard)/settings/page.tsx`, `src/lib/db/ops.ts`
- **Dependencies:** None
- **Priority:** `P1 - High`

#### F-10: `duplicateEventAction` timezone/UTC-modulo bug can invert deadline and serving time
- **Module:** Events / Duplication Workflow
- **Existing implementation:** `src/features/events/actions.ts` line 73 computes `shift = (iso) => new Date(new Date(day + "T00:00:00Z").getTime() + (new Date(iso).getTime() % 86400000)).toISOString()`.
- **Problem:** Using UTC midnight modulo (`% 86400000`) breaks whenever `collection_deadline` and `serving_time` straddle UTC midnight (e.g., 11:00 PM IST = 17:30 UTC and 4:00 PM IST = 10:30 UTC), resulting in `serving_time < collection_deadline`.
- **Business impact:** Duplicated events can be created with invalid/inverted timestamps.
- **Recommended solution:** Preserve the exact time delta (`serving_time - collection_deadline`) and compute the new deadline in the organization's timezone (`isoToZonedInput` + `zonedInputToIso`).
- **Files affected:** `src/features/events/actions.ts`
- **Dependencies:** None
- **Priority:** `P1 - High`

---

### Medium (P2) — Disconnected UX, Auth Hygiene, & Operational Gaps

#### F-11: Custom QR image (`qr_image_path`) uploaded in Settings is never rendered on `/pay/[id]`
- **Module:** Payments / UI
- **Existing implementation:** `savePaymentSettingsAction` uploads `qr_image` to `payment-qr/{orgId}` and stores `qr_image_path` on `payment_settings`. `src/app/(dashboard)/pay/[id]/page.tsx` only checks `settings?.upi_id` and renders `QrPayment`.
- **Problem:** Organizers who upload a static QR image (without or alongside a UPI ID) see no effect on the payment page.
- **Business impact:** Confusing UX; wasted storage uploads.
- **Recommended solution:** Generate a short-lived `signedUrl(settings.qr_image_path, 300)` on `/pay/[id]` and render it as a fallback or companion card when `settings?.qr_image_path` is set.
- **Files affected:** `src/app/(dashboard)/pay/[id]/page.tsx`
- **Dependencies:** None
- **Priority:** `P2 - Medium`

#### F-12: `joinByTokenAction` does not update `ORG_COOKIE` to the joined organization
- **Module:** Events / Public Invite Flow
- **Existing implementation:** `src/features/events/actions.ts` line 144 calls `joinByToken()` and `joinEvent()`, then redirects to `/pay/${paymentId}` without setting `ORG_COOKIE`.
- **Problem:** If a user belongs to Org A (in `ORG_COOKIE`) and joins an invite-link event in Org B, navigating to `/events` or `/dashboard` afterwards keeps them in Org A, hiding the event they just joined.
- **Business impact:** Disconnected multi-org user journey.
- **Recommended solution:** Set `ORG_COOKIE` to `ev.org_id` in `joinByTokenAction` (matching `acceptInvitationAction`).
- **Files affected:** `src/features/events/actions.ts`, `src/lib/db/ops.ts`
- **Dependencies:** None
- **Priority:** `P2 - Medium`

#### F-13: `logoutAction` does not sign out Firebase Client Auth; `ORG_COOKIE` missing `secure` flag
- **Module:** Authentication / Security
- **Existing implementation:** `logoutAction` in `src/features/authentication/actions.ts` deletes `SESSION_COOKIE` and `ORG_COOKIE` server-side. `cookieOpts` in `src/features/organizations/actions.ts` omits `secure: process.env.NODE_ENV === "production"`.
- **Problem:** Firebase Client Auth remains signed in in browser storage after logout; `ORG_COOKIE` is sent over plain HTTP if misconfigured.
- **Business impact:** Stale client auth state across account switches; minor cookie transport hardening gap.
- **Recommended solution:** Trigger `signOut(clientAuth())` on sign-out (client button or `/login` mount when no session) and add `secure: process.env.NODE_ENV === "production"` to `cookieOpts`.
- **Files affected:** `src/components/layout/app-shell.tsx`, `src/features/organizations/actions.ts`
- **Dependencies:** None
- **Priority:** `P2 - Medium`

#### F-14: `events/page.tsx` uses UTC date for `today` instead of organization timezone
- **Module:** Events / Localization
- **Existing implementation:** `src/app/(dashboard)/events/page.tsx` line 18 uses `new Date().toISOString().slice(0, 10)`, whereas `dashboard/page.tsx` uses `new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date())`.
- **Problem:** Events occurring on the current day in IST (`UTC+5:30`) appear in "Past" instead of "Upcoming" between 00:00 and 05:30 IST.
- **Business impact:** Incorrect event categorization in `/events`.
- **Recommended solution:** Extract a shared `todayInTz(tz: string)` helper in `src/lib/utils/format.ts` and use it in both `dashboard/page.tsx` and `events/page.tsx`.
- **Files affected:** `src/lib/utils/format.ts`, `src/app/(dashboard)/events/page.tsx`, `src/app/(dashboard)/dashboard/page.tsx`
- **Dependencies:** None
- **Priority:** `P2 - Medium`

#### F-15: Orphaned Firebase Storage files and missing last-admin guard
- **Module:** Storage / Organization Management
- **Existing implementation:** `deleteExpenseAction` deletes the Firestore document without deleting `attachments` from Storage; `saveEventAction` and `savePaymentSettingsAction` overwrite `dish_photo_path` / `qr_image_path` without deleting the old file. `removeMemberAction` / `changeRoleAction` allows a `super_admin` or co-admin to remove/demote the last admin.
- **Problem:** Unbounded Storage growth and potential orphaned organizations with zero admins.
- **Business impact:** Storage cost creep and locked-out organizations.
- **Recommended solution:** Delete replaced/deleted Storage objects via `adminBucket().file(path).delete({ ignoreNotFound: true })`; enforce `>= 1` admin invariant in `removeMemberAction` and `changeRoleAction`.
- **Files affected:** `src/features/expenses/actions.ts`, `src/features/events/actions.ts`, `src/features/payments/actions.ts`, `src/features/organizations/actions.ts`
- **Dependencies:** None
- **Priority:** `P2 - Medium`

#### F-16: `setComplimentaryAction` lacks validation and error handling
- **Module:** Preparation / Server Actions
- **Existing implementation:** `src/features/events/actions.ts` line 109 calls `setComplimentary(...)` without `try/catch` or `ActionState` feedback.
- **Problem:** Unhandled errors crash the request instead of displaying a user-friendly flash message.
- **Business impact:** Poor error UX on the Preparation page.
- **Recommended solution:** Wrap in `try/catch` with `friendlyError` and redirect with `?error=` (matching `setPrepStageAction`).
- **Files affected:** `src/features/events/actions.ts`
- **Dependencies:** None
- **Priority:** `P2 - Medium`

---

### Low (P3) — Technical Debt, Dead Code, & Test Coverage

#### F-17: Unused collections and legacy Supabase helper
- **Module:** Database / Stats
- **Existing implementation:** `C.dishCategories` and `C.savedDishes` in `src/lib/db/core.ts` are unused; `one()` in `src/lib/stats.ts` has a PostgREST comment and is unused.
- **Problem:** Dead code creates confusion about whether Dish Catalog is implemented.
- **Business impact:** Developer confusion.
- **Recommended solution:** Remove `one()` from `src/lib/stats.ts`; either implement Dish Catalog in Phase 4 or remove `dishCategories`/`savedDishes` until needed.
- **Files affected:** `src/lib/db/core.ts`, `src/lib/stats.ts`
- **Dependencies:** None
- **Priority:** `P3 - Low`

#### F-18: Insufficient test coverage for Server Actions, API routes, and real ID formats
- **Module:** Testing / QA
- **Existing implementation:** `tests/unit/validations.test.ts` uses UUIDs instead of Firestore IDs; no unit/integration tests cover `src/features/*/actions.ts`, `/api/webhooks/payments`, `/api/cron/deadline-reminders`, `/api/events/[id]/export`, or `sendDeadlineReminders()`. `node_modules` is absent locally.
- **Problem:** Critical regressions (like `F-01`) pass CI undetected.
- **Business impact:** Low confidence in deployments.
- **Recommended solution:** Add action & API route integration tests using `FakeFirestore`, test with real `newId()` and Firebase UIDs, and run `npm run check` in CI.
- **Files affected:** `tests/unit/validations.test.ts`, `tests/integration/`
- **Dependencies:** `F-01`, `F-03`
- **Priority:** `P2 - Medium`

---

## 4. Phased Implementation Roadmap & Dependency Map

```mermaid
flowchart LR
    P1["Phase 1: Critical Bug Fixes (P0)<br/>F-01, F-02, F-03"]
    P2["Phase 2: Security & Financial Integrity (P1)<br/>F-04, F-08, F-09, F-10, F-13, F-15"]
    P3["Phase 3: Database & Performance Hardening (P1)<br/>F-05, F-06, F-07"]
    P4["Phase 4: UX Completeness & Polish (P2)<br/>F-11, F-12, F-14, F-16, F-17"]
    P5["Phase 5: Automated Test Suite & Prod Readiness (P2)<br/>F-18 + CI/CD"]

    P1 --> P2
    P1 --> P3
    P2 --> P4
    P3 --> P4
    P2 --> P5
    P3 --> P5
    P4 --> P5
```

### Recommended Implementation Sequence

| Phase | Goal | Findings Addressed | Exit Criteria |
| :--- | :--- | :--- | :--- |
| **Phase 1: Critical Fixes** | Restore broken core workflows (payments, expenses, tasks, WhatsApp links, cron reminders) | `F-01`, `F-02`, `F-03` | All forms accept Firestore IDs & UIDs; WhatsApp payment link valid; cron window matches schedule |
| **Phase 2: Security & Financial Integrity** | Harden permissions, multi-currency reporting, rate limiting, cookies, and storage cleanup | `F-04`, `F-08`, `F-09`, `F-10`, `F-13`, `F-15` | Multi-currency reports accurate; UPI settings admin-gated; Storage orphans cleaned; last-admin protected |
| **Phase 3: Database & Scale** | Eliminate unbounded scans, N+1 reads, and 500-write limits | `F-05`, `F-06`, `F-07` | `firestore.indexes.json` populated; batch reads (`getAll`) & chunked writes (`<=400`) in place |
| **Phase 4: UX & Debt Cleanup** | Surface custom QR, fix org cookie on invite-link join, timezone helper, clean dead code | `F-11`, `F-12`, `F-14`, `F-16`, `F-17` | Custom QR visible on `/pay/[id]`; `todayInTz` shared; dead helpers removed |
| **Phase 5: Testing & Prod Readiness** | Full regression coverage for actions, APIs, and Firestore IDs | `F-18` | `npm run check` (`typecheck`, `lint`, `test`, `build`) passes with new action/API tests |
