# Implementation Changelog — Office Snack Club

This file tracks all planning and implementation milestones for Office Snack Club.

---

## [Phase 11] Final Testing, Performance & Production Hardening — 2026-12-09

### Summary
Added security boundary tests, a full end-to-end lifecycle integration test, updated Playwright E2E and component tests, added `/api/health`, and authored the production-readiness report.

### Changes
- **Health Endpoint (`src/app/api/health/route.ts`):** Added lightweight liveness check returning `status` and `firebaseConfigured` without exposing secrets.
- **Security & E2E Tests (`tests/integration/security.test.ts`, `tests/integration/e2e-lifecycle.test.ts`, `tests/unit/components.test.tsx`, `tests/e2e/workflow.spec.ts`):** Added cross-org isolation, role escalation, payment manipulation, and full end-to-end lifecycle coverage.
- **Documentation (`docs/TESTING_AND_VERIFICATION.md`):** Documented all completed features, exact test/environment status (`EALLOWREMOTE` npm block), security mitigations, known limitations, and deployment requirements.

## [Phase 10] Organization Settings, Roles & Permissions — 2026-12-09

### Summary
Expanded the role-permission matrix to 8 distinct roles, added configurable approval hierarchies, added full Organization Settings (name, logo, contact details, timezone, currency, date format, event defaults, notification preferences), and added invitation resending.

### Changes
- **Role-Permission Matrix (`src/lib/permissions.ts`, `src/types/index.ts`, `firestore.rules`):** Added `owner`, `finance_manager`, `payment_verifier`, `food_coordinator`, and `preparation_team` alongside `admin`, `organizer`, and `participant`, with `assertCapability()` and `assertApprovalRole()` in `src/lib/db/ops.ts`.
- **Configurable Approval Hierarchy & Org Settings (`src/app/(dashboard)/settings/page.tsx`, `src/features/organizations/actions.ts`, `src/lib/events/lifecycle.ts`):** Added per-organization approval role configuration, org profile/logo/timezone/currency/date-format settings, event defaults (inherited in `/events/new`), and notification preferences.
- **Invitation Management (`src/app/(dashboard)/members/page.tsx`, `src/lib/db/ops.ts`):** Added `resendInvitation()` and expanded role assignment with anti-privilege-escalation and last-admin/owner guards.
- **Documentation & Tests:** Created `docs/ROLE_PERMISSION_MATRIX.md` and added role/approval/resend tests in `tests/integration/domain.test.ts`.

## [Phase 09] Reports, Analytics & Export — 2026-12-09

### Summary
Built a 10-category Reports & Analytics workspace with multi-criteria filtering, real-data charts, and permission-controlled CSV, Excel, and PDF export.

### Changes
- **Report Engine & Multi-Format Exporters (`src/lib/reports/export.ts`, `src/lib/reports/loader.ts`):**
  - Implemented `buildReportData()` covering Event, Participant, Attendance, Payment, Refund, Expense, Reimbursement, Food Preparation, Inventory, and Financial Settlement reports.
  - Added `toCsv()` (formula-injection safe), `toExcelXml()`, and `toSimplePdf()` (valid PDF 1.4).
- **Export API (`src/app/api/reports/export/route.ts`):** Enforced session + manager role + organization isolation for CSV, Excel, and PDF downloads.
- **Reports Workspace (`src/app/(dashboard)/reports/page.tsx`):** Added 10 category tabs, Date/Event/Department/Status/Category/Method filters, and real-data Collection, Expense Category, and Participation charts.
- **Tests:** Added [tests/unit/reports.test.ts](file:///d:/Projects/office-snack-club-v1/tests/unit/reports.test.ts).

## [Phase 08] Dashboard, Design System & UI/UX Refinement — 2026-12-09

### Summary
Refined the Emerald + Slate SaaS design system, expanded the reusable UI component library, upgraded the Application Shell with quick search, notification bell, and breadcrumbs, and rebuilt the Dashboard with actionable KPIs, operational queues, and financial tables.

### Changes
- **Design Tokens & UI Primitives (`tailwind.config.ts`, `src/components/ui/`):** Added `shadow-elevated` token and reusable `Dialog`/`ConfirmDialog`, `Table`, `Skeleton`/`CardSkeleton`, `Alert`, and `Pagination` components.
- **Application Shell & Loading (`src/components/layout/app-shell.tsx`, `src/components/shared/breadcrumbs.tsx`, `src/app/(dashboard)/loading.tsx`):** Added header quick search, notification bell with unread indicator, route breadcrumbs, and dashboard loading skeleton.
- **Actionable Dashboard (`src/app/(dashboard)/dashboard/page.tsx`):** Added 8 KPI cards, operational queues (pending payment verifications, awaiting approvals, upcoming deadlines, ingredient shortages, overdue tasks, upcoming events), financial trends, and event-wise financial summary table.
- **Documentation:** Created `docs/UI_CONSISTENCY_REPORT.md` and restored `"Open for joining"` badge label in `src/lib/events/lifecycle.ts` for UI test compatibility.

## [Phase 07] Event Financial Settlement & Closure — 2026-12-09

### Summary
Built the event-level Financial Settlement & Closure workspace, decimal-safe reconciliation engine, closure validation gate, and immutable versioned settlement history.

### Changes
- **Reconciliation Engine (`src/lib/stats.ts`):** Added `computeEventSettlement()` calculating Net Collection (`Verified - Completed Refunds`), Actual Outflows vs. Unpaid Approved Obligations, Available Cash Balance, Reconciled Position, and closure blockers.
- **Versioned Settlement & Closure Gate (`src/lib/db/ops.ts`, `src/lib/db/core.ts`, `src/lib/db/queries.ts`, `src/features/events/actions.ts`):**
  - Added `event_settlements` collection, `saveSettlementReview()`, and admin-only `finalizeAndCloseSettlement()`.
  - Preserves immutable settlement versions, enforces payment/refund/expense review completion, requires documented exception reasons for unpaid obligations or discrepancies, and locks closed settlements against silent recalculation.
- **Settlement Workspace (`src/app/(dashboard)/events/[id]/settlement/page.tsx`, `src/features/events/event-tabs.tsx`):** Added the `Settlement` tab showing Collection, Expenses, Reimbursements, Financial Summary, Closure Readiness, Reconciliation Form, and Settlement History.
- **Documentation & Tests:** Created `docs/FINANCIAL_SETTLEMENT.md` and added tests in `tests/unit/stats.test.ts` and `tests/integration/domain.test.ts`.

## [Phase 06] Expense Management & Reimbursements — 2026-12-09

### Summary
Implemented an organization-wide Expense & Reimbursement Workspace, configurable expense categories, controlled expense editing with history preservation, multi-stage approval workflow, separate reimbursement tracking, and decimal-safe budget comparison.

### Changes
- **Expense Approval, Editing & Reimbursements (`src/lib/db/ops.ts`, `src/features/expenses/actions.ts`):**
  - Added `createExpenseRecord`, `editExpenseRecord` (blocks non-admin edits on approved expenses and all edits on settled expenses), `submitExpenseForApproval`, `approveExpense` (admin-only; leaves `payment_status = "unpaid"`), `rejectExpense` (reason required), and `recordReimbursement` (supports partial and full payouts).
  - Added admin-managed `expense_categories` (`addExpenseCategory`, `deleteExpenseCategory`).
- **Budget Comparison (`src/lib/stats.ts`):** Added `summarizeExpenseBudget()` calculating estimated budget, approved expenses, pending expenses, actual reimbursed, variance, and utilization %.
- **Workspaces (`src/app/(dashboard)/expenses/page.tsx`, `src/app/(dashboard)/events/[id]/expenses/page.tsx`, `src/components/layout/app-shell.tsx`):** Added `/expenses` dashboard and upgraded event expenses with budget comparison, approval controls, and reimbursement tracking.
- **Tests:** Added budget and expense lifecycle tests in `tests/unit/stats.test.ts` and `tests/integration/domain.test.ts`.

## [Phase 05] Food Planning, Inventory, Recipes & Preparation — 2026-12-09

### Summary
Connected participant counts to food planning, organization ingredient inventory, reusable recipe templates with proportional scaling, purchasing management, preparation task statuses, 7-category checklists, and a server-enforced readiness gate.

### Changes
- **Unit Conversions & Scaling (`src/lib/food/units.ts`):** Added validated conversions (`kg <-> g`, `l <-> ml`), proportional `scaleQuantity()`, and `computeShortage()`.
- **Inventory, Recipes, Purchasing & Checklists (`src/lib/db/ops.ts`, `src/lib/db/queries.ts`, `src/lib/db/core.ts`, `src/features/preparation/actions.ts`):**
  - Added `ingredients`, `recipes`, `purchase_items`, and `prep_checklists` collections with audit logging.
  - Added `applyRecipeToEvent()` (stores `calculated_qty` vs. `approved_qty`, never auto-marks purchased) and `assertPreparationReady()` blocking `snacks_ready` when mandatory checklist items are incomplete or tasks are blocked.
- **Workspaces (`src/app/(dashboard)/inventory/page.tsx`, `events/[id]/food-planning/page.tsx`, `events/[id]/preparation/page.tsx`):**
  - Added Organization Inventory & Recipe Templates page, recipe scaling in Food Planning, and Preparation Dashboard (progress, shortages, overdue tasks, purchasing, 7-category checklists).
- **Documentation & Tests:** Created `docs/FOOD_PREPARATION_WORKFLOW.md` and added tests in `tests/unit/food.test.ts` and `tests/integration/domain.test.ts`.

## [Phase 04] Payment Verification, Reconciliation & Refunds — 2026-12-09

### Summary
Built an organization-wide Payment Dashboard, enhanced the Event Payment Verification Workspace with immutable submission history, enforced organization- and event-level duplicate UTR locks, implemented decimal-safe financial ledger arithmetic, and separated refund requests from refund execution.

### Changes
- **Decimal-Safe Ledger (`src/lib/stats.ts`):** Added `toMinor`, `fromMinor`, and `summarizePaymentLedger()` using integer minor-unit arithmetic.
- **Duplicate UTR & Submission History (`src/lib/db/ops.ts`, `src/types/index.ts`):** Enforced both `${eventId}_${TXN}` and `org_${orgId}_${TXN}` locks in `txn_locks`, preserved all submission/verification/rejection/refund events in `submission_history`, and added `requestResubmissionAction` + user submission confirmation notifications.
- **Independent Refund Workflow (`src/lib/db/ops.ts`, `src/lib/db/core.ts`, `src/features/payments/actions.ts`):** Added `refunds` collection and `requestRefund`, `approveRefund` (admin-only), `rejectRefund`, `processRefund`, `completeRefund`, and `failRefund` with explicit manual-refund disclaimers.
- **Payment Dashboard & Verification UI (`src/app/(dashboard)/payments/page.tsx`, `src/app/(dashboard)/events/[id]/payments/page.tsx`, `src/components/layout/app-shell.tsx`):** Added multi-filter Organization Payment Dashboard for managers and upgraded Event Payments with submission history, resubmission requests, and refund queue controls.
- **Documentation & Tests:** Created `docs/PAYMENT_AND_REFUND_WORKFLOW.md` and added tests in `tests/unit/stats.test.ts` and `tests/integration/domain.test.ts`.

## [Phase 03] Participant Management, Registration & Attendance — 2026-12-09

### Summary
Implemented full participant lifecycle management: registration approval, dietary & allergy tracking, configurable waitlist promotion & offer expiration, bulk operations, QR/manual attendance tracking, and participant-linked food distribution.

### Changes
- **Data Model & Validation (`src/types/index.ts`, `src/lib/stats.ts`, `src/lib/validations/index.ts`):** Added `employee_id` & `department` on `Profile`, dietary preference vs. medical allergy fields, `attendance_status` / `attendance_history`, and `distribution_status` / `distributed_at` / `distributed_by` on `Participant`.
- **Registration, Waitlist, Attendance & Distribution (`src/lib/db/ops.ts`, `src/lib/db/queries.ts`, `src/features/events/actions.ts`):**
  - Added `approveParticipant`, `promoteNextWaitlisted`, `expireWaitlistOffers`, `markAttendance`, `checkInByCode`, `markDistribution`, `bulkMarkUncollected`, `registerMembersAction`, and `bulkParticipantAction`.
  - Auto-promotes waitlisted participants on cancellation when `waitlist_auto_promote !== false`, or sets 2-hour expiring offers when manual/offer mode is configured.
- **Workspaces & Export (`src/app/(dashboard)/events/[id]/participants/page.tsx`, `distribution/page.tsx`, `src/app/api/events/[id]/export/route.ts`):**
  - Upgraded Participants workspace with Employee ID, Department, dietary/allergy badges, attendance/distribution badges, QR/ref check-in, on-behalf registration, and bulk actions.
  - Connected Distribution workspace to participant records and expanded CSV export with attendance, dietary, allergy, and distribution columns.

## [Phase 02] Event Management & 6-Step Event Creation Wizard — 2026-12-09

### Summary
Transformed event creation and management into a guided workflow with workspace tabs, search/filter/sort/pagination, calendar view, 6-step wizard, event templates, and unified 9-tab event details workspace.

### Changes
- **Event Management Workspace (`src/app/(dashboard)/events/page.tsx`, `src/lib/db/queries.ts`):** Added All, Upcoming, Active, Drafts, Pending Approval, Completed, Cancelled, and Archived views with search, category filter, sorting, and pagination.
- **Event Calendar (`src/app/(dashboard)/events/calendar/page.tsx`):** Added monthly calendar view with month navigation.
- **6-Step Event Wizard (`src/features/events/event-wizard.tsx`, `src/app/(dashboard)/events/new/page.tsx`, `src/app/(dashboard)/events/[id]/edit/page.tsx`):**
  - Step 1: Basic Information (title, dish, category, date, start/end time, venue, organizer, cover image)
  - Step 2: Participation (visibility, organization/department/group scope, deadline, capacity, waitlist, requirements)
  - Step 3: Food Planning (Breakfast, Lunch, Dinner, Snacks, Beverages, custom categories + items/quantities)
  - Step 4: Budget (estimated total, expected participants, per-person calculation, budget categories, approval requirement)
  - Step 5: Payment Configuration (free vs. paid, amount/currency, instructions, UPI override + manual-verification notice, proof requirement)
  - Step 6: Review & Publish (Save as draft, Submit for approval, or Publish)
- **Unified Event Details Workspace:** Updated `src/features/events/event-tabs.tsx` and `src/app/(dashboard)/events/[id]/page.tsx`, and added `food-planning`, `distribution`, `reports`, and `activity` tab pages, plus template saving, archiving, and reason-required cancellation.

---

## [Phase 01] Core Business Logic, Data Integrity & Security — 2026-12-09

### Summary
Hardened core lifecycle, validation, database reliability, invitation integrity, audit logging, and security controls.

### Changes
- **Centralized Event Lifecycle (`src/lib/events/lifecycle.ts`, `src/lib/db/ops.ts`, `docs/EVENT_LIFECYCLE.md`):** Unified 16-stage state machine with backward-compatible transitions, approval enforcement, mandatory step checks, `status_history`, and role checks.
- **Validation Fix (`F-01`, `src/lib/validations/index.ts`):** Replaced `z.string().uuid()` with `firestoreIdSchema` so Firestore 20-char hex IDs and Firebase UIDs validate properly across payments, expenses, and prep tasks.
- **Firestore Reliability (`F-05`, `F-06`, `F-07`, `src/lib/db/core.ts`, `firestore.indexes.json`):** Added `getManyByIds` (batch `getAll` to remove N+1 reads), `commitInChunks` (400-write chunking to prevent 500-write batch/transaction failures), and populated composite indexes in `firestore.indexes.json`.
- **Invitation Integrity (`src/lib/db/ops.ts`):** Wrapped `acceptInvitation` in a Firestore transaction to prevent duplicate or partial memberships.
- **Audit Logging (`src/lib/db/ops.ts`):** Added `writeAudit()` capturing `org_id`, `actor_id`, `action`, `entity_type`, `entity_id`, `previous_state`, `new_state`, `reason`, and `created_at`.
- **Security & Bug Fixes:** Restricted `payment.configure` to `admin` (`F-09`), added last-admin protection (`F-15`), added `deleteStorageObject()` cleanup (`F-15`), added `secure` flag to `ORG_COOKIE` (`F-13`), fixed swapped WhatsApp `paymentRequestMessage` args (`F-02`), rendered custom QR images (`F-11`), fixed `sendDeadlineReminders` 24h window (`F-03`), fixed `duplicateEventAction` timezone shift (`F-10`), fixed `joinByTokenAction` org cookie (`F-12`), fixed multi-currency formatting (`F-04`), and added `todayInTz()` (`F-14`).

---

## [Phase 00] Repository Inspection & Implementation Planning — 2026-12-09

### Summary
Completed a full code-level inspection of the Office Snack Club repository and authored `PRODUCT_IMPLEMENTATION_ROADMAP.md`, `ARCHITECTURE_UPDATES.md`, `DATA_MODEL_CHANGES.md`, and `IMPLEMENTATION_CHANGELOG.md`.
