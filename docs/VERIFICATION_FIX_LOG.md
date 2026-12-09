# Verification Fix Log — Office Snack Club

> **Date:** 2026-12-09  
> **Reference Audit:** [`docs/FINAL_VERIFICATION_REPORT.md`](./FINAL_VERIFICATION_REPORT.md)  
> **Scope:** Corrections for `VER-01` through `VER-12`

---

## Summary Table

| Issue ID | Severity | Status | Summary |
| --- | --- | --- | --- |
| `VER-01` | Critical | **Fixed** | Replaced unsupported `tone="brand"` on `Stat` in `distribution/page.tsx` |
| `VER-02` | Critical | **Fixed** | Removed unsupported `empty` prop on `LineCard` in `reports/page.tsx` |
| `VER-03` | Critical | **Fixed** | Replaced all `assertManager()` calls in `src/lib/db/ops.ts` with granular `assertCapability()` / `assertApprovalRole()` checks + regression tests |
| `VER-04` | Critical | **Fixed** | Eliminated nested `<form>` in `events/[id]/participants/page.tsx` using HTML5 `form="bulk-participants-form"` |
| `VER-05` | High | **Fixed** | Removed unused variables in `events/[id]/activity/page.tsx` and `tests/integration/security.test.ts` |
| `VER-06` | High | **Fixed** | Updated outdated test assertions in `tests/integration/domain.test.ts` |
| `VER-07` | Medium | **Fixed** | Added `EditExpenseForm` client component calling `editExpenseAction` in `src/features/expenses/forms.tsx` and wired it into `src/app/(dashboard)/expenses/page.tsx` |
| `VER-08` | Medium | **Fixed** | Added inline attendance correction `<details>` form (`correction="true"`) in `events/[id]/participants/page.tsx` |
| `VER-09` | Medium | **Partially Fixed** | Fixed dynamic currency prefix on Dashboard `BarCard`; `Organization.date_format` propagation across all `formatDate()` callers documented for dedicated localization pass |
| `VER-10` | Medium | **Partially Fixed** | Added `org?.notification_preferences?.event_reminders === false` check in `sendDeadlineReminders()`; external email transport (`email_enabled`) requires SMTP/Resend credentials |
| `VER-11` | Low | **Documented / Deferred** | `toSimplePdf()` 45-row / 100-char limit requires a multi-page PDF library decision |
| `VER-12` | Low | **Documented / Deferred** | Multi-instance rate limiting (Upstash Redis) and `listAllOrganizations` `count()` optimization require infra/index setup |

---

## Detailed Issue Records

### VER-01 — Distribution `Stat` component `tone="brand"`
- **Original finding:** `Stat` in `src/app/(dashboard)/events/[id]/distribution/page.tsx` passed `tone="brand"`, failing `tsc --noEmit` and `next build`.
- **Root cause:** `Stat` in `src/components/shared/common.tsx` only accepts `tone?: "success" | "warning" | "danger"`.
- **Files modified:** `src/app/(dashboard)/events/[id]/distribution/page.tsx`
- **Correction implemented:** Replaced `tone="brand"` with `tone={summary.distributed > 0 ? "success" : undefined}`.
- **Tests added or updated:** Verified via `npm run typecheck` and `npm run build`.
- **Verification result:** **PASS** (0 TypeScript errors).
- **Remaining limitations:** None.

### VER-02 — Reports `LineCard` unsupported `empty` prop
- **Original finding:** `LineCard` in `src/app/(dashboard)/reports/page.tsx` passed `empty="No participant data yet"`, failing `tsc --noEmit`.
- **Root cause:** `LineCard` in `src/components/shared/charts.tsx` accepts `{ title, data, suffix? }` (no `empty` prop; `LineCard` already renders `"No data yet"` internally when empty).
- **Files modified:** `src/app/(dashboard)/reports/page.tsx`
- **Correction implemented:** Removed the unsupported `empty` prop from `<LineCard>`.
- **Tests added or updated:** Verified via `npm run typecheck` and `npm run build`.
- **Verification result:** **PASS**.
- **Remaining limitations:** None.

### VER-03 — Server-side authorization gap (`assertManager()`)
- **Original finding:** `assertManager()` in `src/lib/db/ops.ts` permitted all 7 non-participant roles (`owner`, `admin`, `organizer`, `finance_manager`, `payment_verifier`, `food_coordinator`, `preparation_team`) to perform restricted operations including `setEventStatus`, `verifyPayment`, `saveSettlementReview`, `createInvitation`, and more.
- **Root cause:** `ops.ts` still called legacy `assertManager()` instead of the granular `MATRIX` capabilities in `src/lib/permissions.ts`.
- **Files modified:**
  - `src/lib/db/ops.ts`
  - `tests/integration/security.test.ts`
  - `tests/integration/domain.test.ts`
- **Correction implemented:** Replaced every call site of `assertManager()` in `src/lib/db/ops.ts` with `assertCapability()` / `assertApprovalRole()`:
  - `createInvitation`, `resendInvitation`: `"member.manage"` when assigning non-participant roles, else `"member.invite"`
  - `changeMemberRole`, `removeMember`: `"member.manage"`
  - `createEvent`, `createEventTemplate`, `deleteEventTemplate`: `"event.create"`
  - `updateEvent`, `deleteDraftEvent`, `archiveEvent`, `setComplimentary`: `"event.manage"`
  - `setEventStatus`: `"event_approval_roles"` for `pending_approval -> approved`, `"event.close"` for `closed`, `"event.manage"` otherwise
  - `setPrepStage`, `applyRecipeToEvent`: `"food.plan"`
  - `joinEvent` (`byManager`), `approveParticipant`, `promoteNextWaitlisted`, `expireWaitlistOffers`, `removeParticipant`, `markAttendance`, `checkInByCode`: `"participant.manage"`
  - `markDistribution`, `bulkMarkUncollected`, `updatePrepTaskStatus`, `seedDefaultChecklists`, `addChecklistItem`, `toggleChecklistItem`: `"task.assign"`
  - `loadPaymentForManager`: `"payment.verify"`
  - `refundPayment`, `rejectRefund`: `assertApprovalRole(..., "refund_approval_roles")`
  - `processRefund`, `completeRefund`, `failRefund`, `recordReimbursement`: `"reimbursement.process"`
  - `upsertIngredient`, `createRecipe`, `deleteRecipe`, `updatePurchaseItem`: `"inventory.manage"`
  - `addExpenseCategory`, `deleteExpenseCategory`: `"org.settings"`
  - `createExpenseRecord`, `editExpenseRecord`, `submitExpenseForApproval`: `"expense.create"`
  - `saveSettlementReview`: `"settlement.manage"`
- **Tests added or updated:**
  - Added comprehensive role-matrix regression test in `tests/integration/security.test.ts` proving `preparation_team` cannot change event status/verify payments/invite members, `participant` cannot run management ops, `organizer` retains event/attendance access, `finance_manager` retains financial ops while blocked from event/member creation, and cross-org isolation holds.
  - Updated `tests/integration/domain.test.ts` where `ORGANIZER` previously called `processRefund`/`completeRefund` and `saveSettlementReview` (now verified to reject `ORGANIZER` and succeed for `ADMIN`).
- **Verification result:** **PASS** (`tests/integration/security.test.ts`: 5/5 passed; `tests/integration/domain.test.ts`: 42/42 passed).
- **Remaining limitations:** Live Firestore/Storage security rules still require verification against a real Firebase project.

### VER-04 — Nested HTML `<form>` in Participants page
- **Original finding:** `src/app/(dashboard)/events/[id]/participants/page.tsx` nested row-level `<form action={markAttendanceAction}>` inside an outer `<form action={bulkParticipantAction}>`.
- **Root cause:** Bulk selection checkboxes were wrapped inside a `<form>` that also enclosed the participant row cards.
- **Files modified:** `src/app/(dashboard)/events/[id]/participants/page.tsx`
- **Correction implemented:** Removed the outer `<form>` wrapper around `<Card>`, attached `form="bulk-participants-form"` to each participant `<input type="checkbox">`, and placed `<form id="bulk-participants-form" action={bulkParticipantAction}>` cleanly outside `<Card>`.
- **Tests added or updated:** Verified via `npm run typecheck`, `npm run lint`, and `npm run build`.
- **Verification result:** **PASS** (valid HTML with separate forms).
- **Remaining limitations:** Browser interaction (DOM form submission) should be verified in Playwright E2E against staging Firebase.

### VER-05 — ESLint unused variables
- **Original finding:** `eslint .` failed with unused-variable errors in `src/app/(dashboard)/events/[id]/activity/page.tsx` (`e`) and `tests/integration/security.test.ts` (`orgB`).
- **Root cause:** Leftover unused assignments from earlier edits.
- **Files modified:**
  - `src/app/(dashboard)/events/[id]/activity/page.tsx`
  - `tests/integration/security.test.ts`
- **Correction implemented:** Removed the unused `const e =` and `let orgB: string` / `orgB =` bindings.
- **Tests added or updated:** `npm run lint` (`eslint .`).
- **Verification result:** **PASS** (0 lint errors/warnings).
- **Remaining limitations:** None.

### VER-06 — Outdated assertion in `tests/integration/domain.test.ts`
- **Original finding:** `tests/integration/domain.test.ts:316` asserted `"only organization admins"`, which was outdated after configurable approval hierarchies were introduced.
- **Root cause:** Test message expectation had not been updated alongside configurable `approval_hierarchy`.
- **Files modified:** `tests/integration/domain.test.ts`
- **Correction implemented:** Updated expectation to match `assertApprovalRole`'s `DomainError("Not allowed")`.
- **Tests added or updated:** `tests/integration/domain.test.ts` (42/42 passing).
- **Verification result:** **PASS**.
- **Remaining limitations:** None.

### VER-07 — Missing UI trigger for `editExpenseAction`
- **Original finding:** `editExpenseAction` and `editExpenseRecord` existed on the server without an edit UI in `/expenses`.
- **Root cause:** Form component for editing expenses was not wired in `src/features/expenses/forms.tsx`.
- **Files modified:**
  - `src/features/expenses/forms.tsx`
  - `src/app/(dashboard)/expenses/page.tsx`
- **Correction implemented:** Added `EditExpenseForm` client component in `src/features/expenses/forms.tsx` using `useActionState(editExpenseAction, {})` inside an inline `<details>` trigger, rendered on non-paid expenses for authorized users in `src/app/(dashboard)/expenses/page.tsx`.
- **Tests added or updated:** Verified via `npm run typecheck` and `npm run build`.
- **Verification result:** **PASS**.
- **Remaining limitations:** `src/app/(dashboard)/events/[id]/expenses/page.tsx` can also reuse `EditExpenseForm` if event-level inline editing is desired.

### VER-08 — Missing UI for attendance correction
- **Original finding:** `markAttendance(..., { correction: true, note })` existed on the server without a UI control for already checked-in participants.
- **Root cause:** Attendance row in `events/[id]/participants/page.tsx` only rendered `Check in` when not yet checked in.
- **Files modified:** `src/app/(dashboard)/events/[id]/participants/page.tsx`
- **Correction implemented:** Added an inline `<details>` `"Correct attendance"` form (`correction="true"`, status select, and note input) for checked-in participants.
- **Tests added or updated:** Verified via `npm run typecheck` and `npm run build`.
- **Verification result:** **PASS**.
- **Remaining limitations:** Full `attendance_history` popover inspection can be added in a future UI enhancement if needed.

### VER-09 — `Organization.date_format` and Dashboard currency prefix
- **Original finding:** Dashboard `BarCard` hardcoded `prefix="₹"`, and `formatDate()` did not apply `Organization.date_format`.
- **Root cause:** `dashboard/page.tsx` passed literal `"₹"` and `formatDate()` uses `"en-IN"` without a format parameter.
- **Files modified:** `src/app/(dashboard)/dashboard/page.tsx`
- **Correction implemented:** Updated `BarCard` on `/dashboard` to use `primaryCurrency === "INR" ? "₹" : \`${primaryCurrency} \``.
- **Tests added or updated:** Verified via `npm run typecheck` and `npm run build`.
- **Verification result:** **Partially Fixed**.
- **Remaining limitations:** Propagating `Organization.date_format` across all `formatDate()` call sites across ~30 pages was deferred to avoid sweeping signature changes during a targeted bug-fix pass.

### VER-10 — `sendDeadlineReminders` notification preference check & email transport
- **Original finding:** `sendDeadlineReminders()` did not check `org.notification_preferences?.event_reminders === false`, and `email_enabled` had no email provider transport.
- **Root cause:** Cron loop did not load `Organization` preferences; no SMTP/Resend SDK is configured.
- **Files modified:** `src/lib/db/ops.ts`
- **Correction implemented:** Added an organization lookup in `sendDeadlineReminders()` that skips organizations where `org?.notification_preferences?.event_reminders === false`.
- **Tests added or updated:** Verified via `npm test` (`deadline reminders` test passes).
- **Verification result:** **Partially Fixed**.
- **Remaining limitations:** Delivering actual outbound emails (`email_enabled`) requires an architectural decision and external SMTP/Resend credentials.

### VER-11 — `toSimplePdf()` 45-row / 100-char truncation
- **Original finding:** `src/lib/reports/export.ts` (`toSimplePdf`) renders a single-page PDF capped at 45 rows / 100 chars per line.
- **Root cause:** Minimal dependency-free PDF writer.
- **Files modified:** None (documented).
- **Correction implemented:** Deferred; requires adding a multi-page PDF library (e.g., `pdfkit` or `@react-pdf/renderer`) and updating dependencies.
- **Tests added or updated:** None.
- **Verification result:** **Deferred / Documented**.
- **Remaining limitations:** Large report exports (>45 rows) should use CSV or Excel (`.xlsx`) until multi-page PDF generation is added.

### VER-12 — In-memory `rateLimit` and `listAllOrganizations` query scaling
- **Original finding:** `rateLimit()` uses in-memory `Map` (resets per serverless instance); `listAllOrganizations()` runs per-org queries.
- **Root cause:** Serverless-external Redis store and Firestore aggregation indexes are not provisioned.
- **Files modified:** None (documented).
- **Correction implemented:** Deferred; requires Upstash Redis credentials/configuration and Firestore aggregation index verification.
- **Tests added or updated:** None.
- **Verification result:** **Deferred / Documented**.
- **Remaining limitations:** Multi-instance rate limiting is not shared across Vercel lambdas without an external store.
