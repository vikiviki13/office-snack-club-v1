# Architecture Updates — Office Snack Club

> **Inspection Date:** 2026-12-09  
> **Baseline:** Next.js 15 App Router + React 19 + Firebase Auth / Firestore / Storage.  
> **Implementation Status:** Phase 01 & Phase 02 architectural updates implemented (see `docs/EVENT_LIFECYCLE.md` and `docs/IMPLEMENTATION_CHANGELOG.md`).

---

## 1. Current System Architecture

```mermaid
flowchart TB
    subgraph Client["Browser / PWA (React 19)"]
        UI["App Router Pages & Forms"]
        FBClient["Firebase Client SDK<br/>(Auth + onSnapshot RealtimeRefresh)"]
        SW["Service Worker (public/sw.js)"]
    end

    subgraph Server["Next.js Server (Node.js Runtime)"]
        MW["Edge Middleware (src/middleware.ts)<br/>Cookie presence gate"]
        Auth["Server Auth (src/lib/auth.ts)<br/>verifySessionCookie + Membership"]
        Actions["Server Actions (src/features/*/actions.ts)"]
        APIs["API Routes<br/>/api/auth/session<br/>/api/webhooks/payments<br/>/api/cron/deadline-reminders<br/>/api/events/[id]/export"]
        Ops["Domain & Write Layer (src/lib/db/ops.ts)"]
        Queries["Read Layer (src/lib/db/queries.ts)"]
        Storage["Storage Helper (src/lib/storage.ts)"]
    end

    subgraph Firebase["Firebase Cloud"]
        FBAuth["Firebase Auth"]
        FS["Cloud Firestore"]
        GCS["Firebase Storage (Private)"]
    end

    UI -->|"Sign in / Register"| FBClient --> FBAuth
    FBClient -->|"ID Token"| APIs
    FBClient -->|"Read-only listeners"| FS
    UI -->|"FormData / RSC"| Actions --> Auth --> Ops --> FS
    Actions --> Storage --> GCS
    Queries --> FS
    MW --> Actions
```

### Key Architectural Observations
1. **Write Isolation:** All writes go exclusively through Next.js Server Actions / API Routes using `firebase-admin` (`src/lib/firebase/admin.ts`). `firestore.rules` denies 100% of client writes and `storage.rules` denies 100% of client reads/writes.
2. **Real-Time Refresh:** `RealtimeRefresh` (`src/components/shared/realtime-refresh.tsx`) uses client-side `onSnapshot` on `notifications`, `payments`, `participants`, and `events` to trigger `router.refresh()`.
3. **Edge Middleware Limitation:** `src/middleware.ts` only checks for cookie existence (`osc_session`), deferring cryptographic verification to `getContext()` in `src/lib/auth.ts` (cached per-request via React `cache()`).

---

## 2. Planned Architectural Updates

### 2.1 Unified Validation & ID Typing (`Phase 1`)
- **Current:** `src/lib/validations/index.ts` mixes `.uuid()` (leftover from a prior Postgres/Supabase design) with opaque string checks (`organizer_id`).
- **Update:** Introduce a canonical `firestoreIdSchema` and `uidSchema` in `src/lib/validations/index.ts` matching `newId()` (20-char hex), seeded IDs, and Firebase UIDs. Ensure all Server Actions return structured `ActionState` errors mapped to the correct field.

### 2.2 Authorization & Capability Consolidation (`Phase 2`)
- **Current:** `src/lib/permissions.ts` defines a `MATRIX` of capabilities (`can()`), while `src/lib/db/ops.ts` independently implements `assertMember()` and `assertManager(orgId, uid, adminOnly)`. `settings/page.tsx` and `savePaymentSettingsAction` use `requireManager()`, allowing `organizer` role to change org-wide UPI IDs.
- **Update:**
  - Make `permissions.ts` the single source of truth for role capabilities, imported by both UI components and `ops.ts` / Server Actions.
  - Restrict `payment.configure` (editing org UPI ID / QR) to `admin` (or require explicit admin approval + audit alert).
  - Add an invariant in `ops.ts` / `organizations/actions.ts` preventing removal or demotion of the last `admin` of an organization.

### 2.3 Query Layer & Firestore Index Strategy (`Phase 3`)
- **Current:** `src/lib/db/core.ts` (`listWhere`) executes unordered equality queries and loads full result sets into Node.js memory for sorting, slicing, and N+1 hydration. `firestore.indexes.json` is empty.
- **Update:**
  - Add `queryDocs` with `.orderBy()`, `.limit()`, and cursor pagination (`startAfter`) to `src/lib/db/core.ts`.
  - Replace N+1 `getById` loops in `queries.ts` with chunked `db().getAll(...refs)` calls.
  - Populate `firestore.indexes.json` for all composite queries.
  - Decouple notification fan-out from the atomic `transition()` transaction in `src/lib/db/ops.ts` using chunked batches (`<= 400` ops per batch) to avoid Firestore's 500-write transaction limit.

### 2.4 Distributed Rate Limiting (`Phase 2`)
- **Current:** `src/lib/utils/rate-limit.ts` uses an in-memory `Map`, which resets on cold starts and is not shared across serverless instances.
- **Update:** Abstract `rateLimit()` to support an external store (Upstash Redis REST API via env vars `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`) with graceful fallback to the in-memory limiter in local development.

### 2.5 Cron & Reminder Architecture (`Phase 1`)
- **Current:** `vercel.json` triggers `/api/cron/deadline-reminders` once daily (`30 10 * * *`), while `sendDeadlineReminders()` only matches events within a 1-hour window.
- **Update:** Update `sendDeadlineReminders()` to scan events with deadlines in the next 24 hours (aligned with the daily cron) and record `reminder.deadline` idempotently, or support configurable lookahead hours via env/parameter.

### 2.6 Storage Lifecycle & Custom QR Rendering (`Phase 2` & `Phase 4`)
- **Current:** `uploadValidated` writes to Firebase Storage, but deletions/replacements never remove old objects. `qr_image_path` is stored in `payment_settings` but never rendered on `/pay/[id]`.
- **Update:**
  - Add `deleteStorageObject(path)` in `src/lib/storage.ts` and invoke it when deleting expenses or replacing `dish_photo_path` / `qr_image_path`.
  - Render `settings.qr_image_path` via short-lived `signedUrl` on `src/app/(dashboard)/pay/[id]/page.tsx`.

### 2.7 Multi-Currency & Timezone Consistency (`Phase 2` & `Phase 4`)
- **Current:** `ManagerDashboard` and `ReportsPage` aggregate amounts across currencies and default to `INR` (`₹`). `events/page.tsx` computes `today` in UTC.
- **Update:**
  - Add `todayInTz(tz)` in `src/lib/utils/format.ts` and use it everywhere `today` is computed.
  - Pass `event.currency` to all `formatMoney()` calls in `ReportsPage` and group multi-currency totals in `ManagerDashboard`.
