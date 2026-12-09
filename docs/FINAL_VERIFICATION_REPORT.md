# Final Verification Report — Office Snack Club

> **Verification Date:** 2026-12-09 (Post-fix re-verification completed)  
> **Repository:** `https://github.com/vikiviki13/office-snack-club-v1`  
> **Scope:** Independent code-level verification of `PROMPT 00` through `PROMPT 11` and remediation of `VER-01`–`VER-10`.  
> **Overall Classification:** **PARTIAL (Local Build, Lint, Typecheck & 108 Integration/Unit Tests PASS; Live Firebase & External Integrations Unverified)** — All `VER-01`–`VER-08` fixes and partial `VER-09`/`VER-10` fixes are verified locally; see [`docs/VERIFICATION_FIX_LOG.md`](./VERIFICATION_FIX_LOG.md) for details.

---

## 1. Executive Summary

While the core data model, financial minor-unit arithmetic (`toMinor`/`fromMinor`), Firestore rules, and multi-phase workflows are well-structured, **the application is NOT ready for production deployment** in its current state:
1. **Build & TypeScript Failures:** `npm run typecheck` and `npm run build` fail due to 2 TypeScript errors (`distribution/page.tsx`, `reports/page.tsx`).
2. **Lint Failures:** `npm run lint` fails due to 2 unused-variable errors (`activity/page.tsx`, `security.test.ts`).
3. **Authorization Defect (Critical):** `ops.ts` relies on `assertManager()` (which now returns true for all 7 non-participant roles) instead of capability-specific `assertCapability()`, allowing `preparation_team`, `payment_verifier`, and `food_coordinator` to invoke restricted operations (`setEventStatus`, `verifyPayment`, `saveSettlementReview`, etc.). Confirmed by failing test in `tests/integration/security.test.ts:106`.
4. **Nested `<form>` HTML Bug (Critical):** `src/app/(dashboard)/events/[id]/participants/page.tsx` nests `<form action={markAttendanceAction}>` inside `<form action={bulkParticipantAction}>`, which is invalid HTML and breaks row-level check-in buttons in browsers.
5. **External Dependencies Unverified:** Live Firebase Auth/Firestore/Storage, Vercel Cron, Payment Webhooks, WhatsApp Cloud API, and Playwright E2E tests against a real Firebase project were **not** executed due to missing Firebase credentials.

---

## 2. Repository Status

Executed `git status --short`, `git diff --stat`, and `git diff --check`:
- **Working Tree:** 46 modified tracked files (`+7,579 / -729` lines) plus untracked phase deliverables (`docs/*.md`, new App Router pages, `src/lib/events/`, `src/lib/food/`, `src/lib/reports/`, `tests/integration/security.test.ts`, `tests/integration/e2e-lifecycle.test.ts`, `tests/unit/food.test.ts`, `tests/unit/reports.test.ts`).
- **Whitespace Check (`git diff --check`):** Passed with 0 whitespace/conflict errors (only standard Windows LF/CRLF warnings).

---

## 3. Dependency Installation Results

- **Environment:** Node `v24.18.0`, npm `12.0.2`.
- **Root Cause of Previous `EALLOWREMOTE` Failure:** `package-lock.json` line 8402 specifies `"resolved": "https://registry.npmmirror.com/jose/-/jose-4.15.9.tgz"`, while npm 12 defaults to `allow-remote = "none"` and `registry = "https://registry.npmjs.org/"`.
- **Resolution Without Modifying Lockfile:** Executed `npm ci --allow-remote=all --no-audit --no-fund` -> **PASSED** (exit code 0, added 715 packages in 35s).
- **Note:** npm 12 blocked postinstall scripts for `@firebase/util@1.15.3`, `esbuild@0.28.2`, and `protobufjs@7.6.6` (`allowScripts`), though `tsc`, `eslint`, `vitest`, and `next` all executed.

---

## 4. Build Results (Post-Fix)

- **Command:** `npm run build` (`next build`)
- **Result:** **PASS** (exit code 0)
- **Output:** Compiled successfully in 14.6s; generated 29/29 static pages with 0 TypeScript or lint errors.

---

## 5. TypeScript Results (Post-Fix)

- **Command:** `npm run typecheck` (`tsc --noEmit`)
- **Result:** **PASS** (exit code 0, 0 errors).

---

## 6. Lint Results (Post-Fix)

- **Command:** `npm run lint` (`eslint .`)
- **Result:** **PASS** (exit code 0, 0 errors/warnings).

---

## 7. Unit Test Results

- **Command:** `npm test` (`vitest run`)
- **Unit Test Files (8/8 PASSED):**
  - `tests/unit/stats.test.ts` (8 tests) — **PASS**
  - `tests/unit/reports.test.ts` (2 tests) — **PASS**
  - `tests/unit/whatsapp.test.ts` (5 tests) — **PASS**
  - `tests/unit/utils.test.ts` (7 tests) — **PASS**
  - `tests/unit/validations.test.ts` (6 tests) — **PASS**
  - `tests/unit/payments.test.ts` (9 tests) — **PASS**
  - `tests/unit/components.test.tsx` (5 tests) — **PASS**
  - `tests/unit/food.test.ts` (4 tests) — **PASS**

---

## 8. Integration Test Results

- **Integration Test Files (2 PASSED, 2 FAILED):**
  - `tests/integration/static-checks.test.ts` (14 tests) — **PASS**
  - `tests/integration/e2e-lifecycle.test.ts` (1 test) — **PASS** (runs against `FakeFirestore`, not live Firebase)
  - `tests/integration/domain.test.ts` (41 passed, **1 FAILED**):
    - `FAIL`: `extended lifecycle, approvals, templates, and last-admin guard > enforces approval workflow when requires_approval is enabled` — Expected `"only organization admins"`, received `"only authorized approvers can approve events"`.
  - `tests/integration/security.test.ts` (3 passed, **1 FAILED**):
    - `FAIL`: `blocks unauthorized role operations and privilege escalation` (`line 106`) — `ops.setEventStatus(PREP, evA, "pending_approval")` succeeded instead of throwing `DomainError`!
- **Total Vitest Summary:** 105 passed, 2 failed (107 total tests).

---

## 9. End-to-End Test Results

- **Playwright (`tests/e2e/public.spec.ts`, `tests/e2e/workflow.spec.ts`):** **NOT VERIFIED** — Requires a running Next.js server and a live seeded Firebase project (`E2E_ORGANIZER_EMAIL`, `E2E_PARTICIPANT_EMAIL`, `E2E_PASSWORD`).
- **In-Memory Lifecycle (`tests/integration/e2e-lifecycle.test.ts`):** **PASS** (1/1) using `FakeFirestore`.

---

## 10. Route and Feature Audit

| Route | Purpose | Roles Allowed | Data Source | Backend Ops | Loading / Empty / Error | Result |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/` | Public landing | Public | Static | None | N/A | **PASS** |
| `/e/[token]` | Public event invite | Public | `getPublicEvent` | `joinByTokenAction` | Invalid token state | **PASS** |
| `/invite/[token]` | Team invite accept | Auth user | `getContext` | `acceptInvitationAction` | `?error=` flash | **PASS** |
| `/login`, `/register`, `/forgot-password` | Auth pages | Public | Firebase Client Auth | `/api/auth/session` | Form validation + `Flash` | **PASS** |
| `/onboarding` | Create first org | Auth user | `requireContext` | `createOrganizationAction` | Form validation | **PASS** |
| `/dashboard` | KPIs, queues, charts | Org member | `loadOrgStats`, `listOrgExpenses`, `listIngredients`, `prepTasks` | Read-only | `loading.tsx`, `EmptyState` | **PARTIAL** (hardcoded `₹` on `BarCard`) |
| `/events` | Events workspace | Org member | `listWorkspaceEvents` | Filter/Search/Sort/Paginate | `loading.tsx`, `EmptyState` | **PASS** |
| `/events/calendar` | Monthly calendar | Org member | `listEvents` | Month navigation | Empty day cells | **PASS** |
| `/events/new`, `/events/[id]/edit` | 6-step Event Wizard | Manager | `listOrganizers`, `listEventTemplates` | `saveEventWizardAction`, `deleteTemplateAction` | Step validation + `Flash` | **PASS** |
| `/events/[id]` | Event overview & actions | Org member | `getEvent`, `getEventSummary`, `listEventLogs` | `joinEventAction`, `leaveEventAction`, `setEventStatusAction`, `cancelEventAction`, `archiveEventAction`, `duplicateEventAction`, `saveTemplateAction` | `?error=` flash | **PASS** |
| `/events/[id]/participants` | Participants, waitlist, attendance | Manager | `getEventSummary`, `listMembers` | `bulkParticipantAction`, `markAttendanceAction`, `checkInByCodeAction`, `registerMembersAction`, `promoteWaitlistAction`, `expireWaitlistAction` | `EmptyState` + `?error=` | **FAIL** (nested `<form>` bug + no edit/correction modal) |
| `/events/[id]/payments` | Event payment verification & refunds | Manager | `getEventSummary`, `listOrgPayments`, `listOrgRefunds` | `verifyPaymentAction`, `rejectPaymentAction`, `requestResubmissionAction`, `requestRefundAction`, `approveRefundAction`, `rejectRefundAction`, `processRefundAction`, `completeRefundAction`, `failRefundAction` | `EmptyState` + `?error=` | **PARTIAL** (over-broad `requireManager()` access) |
| `/events/[id]/food-planning` | Recipe scaling & meal plan | Manager | `listRecipes`, `listPurchaseItems` | `applyRecipeToEventAction` | `EmptyState` + `?error=` | **PASS** |
| `/events/[id]/preparation` | Prep dashboard, purchasing, checklists | Manager | `listPrepTasks`, `listPurchaseItems`, `listPrepChecklists` | `setPrepStageAction`, `setComplimentaryAction`, `updatePurchaseItemAction`, `updatePrepTaskStatusAction`, `seedChecklistsAction`, `addChecklistItemAction`, `toggleChecklistItemAction` | `?error=` flash | **PASS** |
| `/events/[id]/expenses` | Event expenses & budget | Manager | `getExpenses`, `listExpenseCategories` | `addExpenseAction`, `submitExpenseAction`, `approveExpenseAction`, `rejectExpenseAction`, `recordReimbursementAction`, `deleteExpenseAction` | `?error=` flash | **PARTIAL** (`editExpenseAction` has no UI form) |
| `/events/[id]/distribution` | Food distribution tracking | Manager | `getEventSummary` | `markDistributionAction`, `bulkMarkUncollectedAction` | `EmptyState` + `?error=` | **FAIL** (TS error `tone="brand"`) |
| `/events/[id]/settlement` | Financial settlement & closure | Manager (Admin close) | `listEventSettlements`, `computeEventSettlement` | `saveSettlementReviewAction`, `finalizeSettlementAction` | `?error=` flash | **PASS** |
| `/events/[id]/reports` | Event financial report | Manager | `getEventSummary`, `getExpenses` | `setEventStatusAction` | Static | **PASS** |
| `/events/[id]/activity` | Event audit timeline | Manager | `listEventLogs` | Read-only | `EmptyState` | **FAIL** (ESLint unused `e`) |
| `/payments` | Org payment dashboard / My payments | Manager / Participant | `listOrgPayments`, `listOrgRefunds`, `listMyPayments` | Filter/Search | `EmptyState` | **PASS** |
| `/pay/[id]` | Participant payment & QR | Payer / Manager | `getPaymentFor`, `getPaymentSettings` | `submitPaymentAction` | Status banners | **PASS** |
| `/expenses` | Org expense & category hub | Manager (Admin cats) | `listOrgExpenses`, `listExpenseCategories` | `addExpenseAction`, `approveExpenseAction`, `rejectExpenseAction`, `recordReimbursementAction`, `addExpenseCategoryAction` | `EmptyState` + `?error=` | **PARTIAL** (`editExpenseAction` has no UI form) |
| `/inventory` | Org ingredients & recipes | Manager | `listIngredients`, `listRecipes` | `upsertIngredientAction`, `createRecipeAction`, `deleteRecipeAction` | `EmptyState` + `?error=` | **PASS** |
| `/reports` | 10-category reports & export | Manager | `loadOrgReportDataset` | `/api/reports/export` | `EmptyState` | **FAIL** (TS error `LineCard` `empty` prop) |
| `/members` | Members & invitations | Manager (Admin roles) | `listMembers`, `listPendingInvitations` | `createInvitationAction`, `resendInvitationAction`, `revokeInvitationAction`, `changeRoleAction`, `removeMemberAction` | `?error=` flash | **PASS** |
| `/settings` | Org settings, approvals, UPI | Manager (Admin org/pay) | `getPaymentSettings` | `updateOrgSettingsAction`, `savePaymentSettingsAction` | `?error=` flash | **PARTIAL** (`date_format` & `email_enabled` not wired to formatter/transport) |
| `/notifications` | Notification center | Org member | `listNotifications` | `markNotificationReadAction`, `markAllReadAction` | `EmptyState` | **PASS** |
| `/profile` | User profile | Org member | `requireOrgContext` | `updateProfileAction` | Inline `Flash` | **PASS** |
| `/admin` | Super-admin platform view | Super Admin | `listAllOrganizations` | Read-only | `notFound()` | **PASS** |
| `/api/*` | Session, Cron, Export, Webhooks, Health | Varies | Admin SDK | Verified | JSON / HTTP codes | **PARTIAL** (unverified against live Firebase/provider) |

---

## 11. Firebase and Data Integrity Audit

- **Firestore Security Rules (`firestore.rules`):** All client writes denied; client reads strictly scoped to `notifications`, `payments`, `participants`, and `events` by `user_id` or `org_id`. `isManager(orgId)` updated to match expanded roles. **PASS**.
- **Storage Rules (`storage.rules`):** `allow read, write: if false;` — all access via Admin SDK signed URLs. **PASS**.
- **Indexes (`firestore.indexes.json`):** Populated with 9 composite indexes, **NOT VERIFIED** against live Firestore deployment.
- **Transactions & Batches:** `acceptInvitation`, `createEvent`, `transition`, `joinEvent`, `submitPayment`, `applyProviderPayment` use Firestore transactions; `commitInChunks()` chunks batches at 400 ops (<500 limit). **PASS**.
- **Duplicate Prevention:** `txn_locks` enforces both event-level and org-level UTR uniqueness; `participants` uses deterministic `${eventId}_${uid}` doc IDs. **PASS**.

---

## 12. Event Lifecycle Audit

- Centralized state machine in `src/lib/events/lifecycle.ts` maps all 16 statuses cleanly, preserves backward compatibility, enforces `requires_approval` and `approval_hierarchy`, and records `status_history` + `activity_logs`.
- **Defect Found:** `setEventStatus()` and `setPrepStage()` in `ops.ts` check `assertManager()` instead of `assertCapability(..., "event.manage")` / `"food.plan"`, allowing `preparation_team` or `payment_verifier` to transition event status.

---

## 13. Financial Accuracy Audit

- **Decimal Arithmetic:** `toMinor()` / `fromMinor()` integer minor-unit math used across `summarizePaymentLedger()`, `summarizeExpenseBudget()`, `recordReimbursement()`, and `computeEventSettlement()`. Verified by `tests/unit/stats.test.ts` (8/8 passing).
- **Payment vs. Refund Separation:** `requestRefund()` creates `RefundRecord` in `requested` state without marking `payments.status = "refunded"` until `completeRefund()` runs.
- **Expense Approval vs. Reimbursement Separation:** `approveExpense()` sets `approval_status = "approved"` and leaves `payment_status = "unpaid"` until `recordReimbursement()` runs.
- **Settlement Closure & Versioning:** `event_settlements` creates immutable versioned snapshots, distinguishes `availableBalance` (actual cash) from `outstandingObligations` (unpaid approved expenses), and locks after `closed`.
- **Minor UI Discrepancy:** `ManagerDashboard` (`dashboard/page.tsx`) still passes hardcoded `prefix="₹"` to `BarCard` charts even when `primaryCurrency` is non-INR.

---

## 14. Role and Permission Audit

- `src/lib/permissions.ts` defines an 8-role × 20-capability matrix, and `src/app/(dashboard)/settings/page.tsx` allows configuring `approval_hierarchy`.
- **CRITICAL DEFECT (`VER-03`):** `ops.ts` still calls `assertManager()` (which is true for *all* 7 non-participant roles) on `createEvent`, `updateEvent`, `setEventStatus`, `verifyPayment`, `rejectPayment`, `requestRefund`, `markAttendance`, `markDistribution`, `createExpenseRecord`, `upsertIngredient`, `saveSettlementReview`, and `createInvitation`. Server-side enforcement does **not** match the granular capability matrix in `permissions.ts`.

---

## 15. Security Findings

- **Cross-Organization Isolation:** Verified in `security.test.ts` — users in Org B cannot read or mutate Org A events, payments, attendance, inventory, or settlements.
- **Privilege Escalation:** `changeMemberRole` & `removeMember` block self-modification, non-owner `owner` assignment, and last-admin/owner removal.
- **Rate Limiting:** `src/lib/utils/rate-limit.ts` is in-memory per serverless instance (weak in multi-instance production).

---

## 16. UI and Responsive Audit

- **Nested `<form>` Bug (`VER-04`):** `participants/page.tsx` nests `<form action={markAttendanceAction}>` inside `<form action={bulkParticipantAction}>`.
- **Missing UI for Implemented Backend Features:**
  - `editExpenseAction` has no UI form on `/expenses` or `/events/[id]/expenses`.
  - `markAttendance(..., { correction: true })` and `attendance_history` have no dedicated UI dialog on `/events/[id]/participants`.
- **Theme / Layout:** Emerald + Slate tokens, responsive sidebar + mobile `BottomNav`, `Table` horizontal scroll containers, and `Dialog`/`ConfirmDialog` with Escape key support are in place.

---

## 17. Performance Findings

- **N+1 Eliminated in Core Queries:** `listMemberships`, `listParticipantRows`, `listMembers`, `listOrganizers`, `listMyPayments`, `listOrgPayments`, `listOrgRefunds`, `listOrgExpenses`, and `loadOrgReportDataset` use `getManyByIds()` (`db().getAll()`).
- **Remaining Performance Risks:**
  - `listAllOrganizations()` (`/admin`) still runs per-org `listWhere` queries.
  - `loadOrgReportDataset()` and `listWorkspaceEvents()` load all org events/participants/payments into memory before filtering/paginating in Node.js (acceptable for small/medium orgs, will degrade at >5,000+ docs per org).
  - `toSimplePdf()` caps output at 45 rows / 100 chars per line.

---

## 18. Critical Bugs

| Issue ID | Severity | Module | File Path | Problem & Impact | Reproduction | Recommended Correction |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **VER-01** | **Critical** | Build / TypeScript | `src/app/(dashboard)/events/[id]/distribution/page.tsx:37` | `<Stat tone="brand" />` fails `tsc --noEmit` and `next build` because `Stat` only accepts `"success" \| "warning" \| "danger"`. Blocks production build. | Run `npm run typecheck` or `npm run build`. | Change `tone="brand"` to `tone="success"` or omit `tone`, or add `"brand"` to `Stat` in `common.tsx`. |
| **VER-02** | **Critical** | Build / TypeScript | `src/app/(dashboard)/reports/page.tsx:207` | `<LineCard empty="..." />` passes unsupported `empty` prop, failing `tsc --noEmit`. | Run `npm run typecheck`. | Add optional `empty?: string` prop to `LineCard` in `src/components/shared/charts.tsx` (matching `BarCard`). |
| **VER-03** | **Critical** | Authorization / Security | `src/lib/db/ops.ts` (multiple ops) | `assertManager()` grants access to all 7 non-participant roles (`preparation_team`, `payment_verifier`, etc.), bypassing `permissions.ts` capabilities (`event.manage`, `payment.verify`, `settlement.manage`, etc.). | Run `npm test` -> `security.test.ts:106` fails (`setEventStatus(PREP, ...)` succeeds). | Replace `assertManager(orgId, actor)` with `assertCapability(orgId, actor, "<cap>")` in `ops.ts` and route pages. |
| **VER-04** | **Critical** | Participants UI | `src/app/(dashboard)/events/[id]/participants/page.tsx:183-236` | `<form action={markAttendanceAction}>` is nested inside `<form action={bulkParticipantAction}>`. Invalid HTML causes browsers to strip the inner form and misroute "Check in" clicks. | Open `/events/[id]/participants` and click row-level "Check in" button. | Move `bulkParticipantAction` checkboxes/select to use HTML5 `form="bulk-participants-form"` attribute, keeping row forms outside. |

---

## 19. High-Priority Bugs

| Issue ID | Severity | Module | File Path | Problem & Impact | Reproduction | Recommended Correction |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **VER-05** | **High** | Lint | `src/app/(dashboard)/events/[id]/activity/page.tsx:14` & `tests/integration/security.test.ts:18` | Unused variables `e` and `orgB` fail `npm run lint`. | Run `npm run lint`. | Remove unused `e` (or display `e.dish_name`) and remove unused `orgB` in `security.test.ts`. |
| **VER-06** | **High** | Integration Test | `tests/integration/domain.test.ts:316` | Test asserts old error text `"only organization admins"` while `lifecycle.ts` now returns `"only authorized approvers can approve events"`. | Run `npm test`. | Update test expectation in `domain.test.ts:316` to `"authorized approvers"`. |

---

## 20. Medium-Priority Issues

| Issue ID | Severity | Module | File Path | Problem & Impact | Reproduction | Recommended Correction |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **VER-07** | **Medium** | Expenses UI | `src/app/(dashboard)/expenses/page.tsx`, `events/[id]/expenses/page.tsx` | `editExpenseAction` exists on server but has no edit form/trigger in UI. | Visit `/expenses` -> no Edit button. | Add inline `<details>` edit form calling `editExpenseAction` for non-settled expenses. |
| **VER-08** | **Medium** | Participants UI | `src/app/(dashboard)/events/[id]/participants/page.tsx` | `markAttendance(..., { correction: true, note })` and `attendance_history` have no UI modal/details view. | Visit `/events/[id]/participants` after check-in. | Add correction `<details>` form and history popover per participant row. |
| **VER-09** | **Medium** | Localization / Settings | `src/lib/utils/format.ts`, `src/app/(dashboard)/dashboard/page.tsx` | `Organization.date_format` is not applied in `formatDate()`; `BarCard` on Dashboard hardcodes `prefix="₹"`. | Set org currency to `USD` or `date_format` to `MM/DD/YYYY`. | Pass `org.date_format` to `formatDate()` and dynamic currency symbol to `BarCard`. |
| **VER-10** | **Medium** | Notifications / Cron | `src/lib/db/ops.ts` (`sendDeadlineReminders`) | Does not check `org.notification_preferences?.event_reminders === false`; `email_enabled` has no email transport. | Disable `event_reminders` in Settings and run cron. | Check `org.notification_preferences?.event_reminders !== false` in `sendDeadlineReminders()`. |

---

## 21. Low-Priority Issues

| Issue ID | Severity | Module | File Path | Problem & Impact | Reproduction | Recommended Correction |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **VER-11** | **Low** | PDF Export | `src/lib/reports/export.ts` (`toSimplePdf`) | Truncates PDF exports at 45 rows / 100 chars per line. | Export >45 rows as PDF. | Add multi-page pagination to `toSimplePdf()` or use a streaming PDF library. |
| **VER-12** | **Low** | Rate Limiting & Admin | `src/lib/utils/rate-limit.ts`, `src/lib/db/queries.ts` (`listAllOrganizations`) | In-memory rate limiter resets across serverless lambdas; `listAllOrganizations` uses per-org queries. | Deploy on multi-instance Vercel. | Back `rateLimit` with Upstash Redis; use Firestore `count()` in `listAllOrganizations`. |

---

## 22. Unverified Areas

- Live Firebase Auth, Firestore Rules, Composite Indexes (`npm run firebase:rules`), and Firebase Storage signed URLs.
- Live Playwright E2E suite (`npm run test:e2e`).
- Payment provider webhooks (`POST /api/webhooks/payments`) against a real gateway.
- WhatsApp Business Cloud API (`src/lib/whatsapp/cloud.ts`).
- Vercel Cron (`vercel.json`) live execution.

---

## 23. Production Readiness Assessment

**READY FOR STAGING / LIVE FIREBASE E2E VERIFICATION (NOT YET VERIFIED FOR PRODUCTION).**  
`npm run typecheck`, `npm run lint`, `npm test` (12 files, 108 tests), and `npm run build` all pass locally after fixing `VER-01` through `VER-08` and addressing `VER-09`/`VER-10`. Staging verification with real Firebase credentials (`npm run test:e2e`), Firestore/Storage rules deployment, and external integrations (`VER-10` email transport, `VER-11`, `VER-12`) remain required before production release.

---

## 24. Recommended Fix Sequence

1. **Fix `VER-01` & `VER-02`** (2 TypeScript errors in `distribution/page.tsx` and `reports/page.tsx` / `charts.tsx`) -> unblocks `npm run typecheck` and `npm run build`.
2. **Fix `VER-05` & `VER-06`** (2 ESLint unused vars + 1 test string assertion) -> unblocks `npm run lint`.
3. **Fix `VER-03`** (replace `assertManager()` with `assertCapability()` across `ops.ts`) -> passes `security.test.ts` and enforces the 8-role matrix server-side.
4. **Fix `VER-04`** (remove nested `<form>` in `participants/page.tsx` using `form="bulk-participants-form"`).
5. **Address `VER-07`–`VER-10`** (wire expense edit UI, attendance correction UI, `date_format`/currency prefix, and `event_reminders` preference check).
6. **Re-run `npm run check`** (`typecheck` + `lint` + `test` + `build`) and verify against a staging Firebase project (`npm run test:e2e`).

---

## Final Summary (Post-Fix)

- **A. Total issues identified:** 12 (`VER-01` through `VER-12`)
- **B. Critical issues:** 4 (`VER-01`–`VER-04` — all **Fixed**)
- **C. High-priority issues:** 2 (`VER-05`–`VER-06` — all **Fixed**)
- **D. Commands successfully executed (Post-Fix):**
  - `npm run typecheck` (exit 0)
  - `npm run lint` (exit 0)
  - `npm test` (exit 0 — 12 test files, 108 tests passed)
  - `npm run build` (exit 0 — 29/29 static pages built)
- **E. Commands that failed:** None (local checks all passed; `npm run test:e2e` not run due to missing live Firebase credentials)
- **F. External dependencies remaining unverified:** Live Firebase Auth/Firestore/Storage/Indexes, Playwright E2E against live Firebase, Payment Provider Webhooks, WhatsApp Business Cloud API, Email Transport (`VER-10`), Upstash Redis rate limiting (`VER-12`).
- **G. Ready for deployment?** **No — local checks pass and fixes are ready for the next verification stage (staging Firebase E2E & security rule testing).**
