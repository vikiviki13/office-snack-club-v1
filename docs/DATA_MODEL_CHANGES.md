# Data Model Changes — Office Snack Club

> **Inspection Date:** 2026-12-09  
> **Database:** Cloud Firestore (Admin SDK server writes; restricted client reads via `firestore.rules`)

---

## 1. Current Firestore Collections (Verified Against Source)

| Collection (`C` in `src/lib/db/core.ts`) | Document ID Format | Written By | Client Read Rule (`firestore.rules`) | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `users` | Firebase Auth UID | `/api/auth/session`, `profile` action, `seed` | Denied | Stores `full_name`, `email`, `phone`, `avatar_url`, `is_super_admin`, `created_at` |
| `organizations` | `newId()` (20-hex) / `demo-*` | `createOrganization` | Denied | Stores `name`, `slug`, `timezone`, `is_demo`, `created_by`, `created_at` |
| `memberships` | `${orgId}_${uid}` | `createOrganization`, `acceptInvitation`, `joinByToken` | Denied (referenced via `get()` in rules) | Stores `org_id`, `user_id`, `role`, `created_at` |
| `invitations` | `newId()` (20-hex) | `createInvitation`, `acceptInvitation`, `revokeInvitationAction` | Denied | Stores `org_id`, `email`, `role`, `token_hash` (SHA-256), `expires_at`, `accepted_at` |
| `events` | `newId()` (20-hex) / `demo-*` | `createEvent`, `updateEvent`, `transition`, `setPrepStage` | `isManager(org_id)` or (`isMember(org_id)` && `status != 'draft'`) | Stores event details, `code`, `status`, `prep_stage`, `share_token`, `complimentary_portions` |
| `participants` | `${eventId}_${uid}` | `joinEvent`, `leaveEvent`, `removeParticipant` | `user_id == uid` or `isManager(org_id)` | Stores `event_id`, `org_id`, `user_id`, `status`, `payment_id`, `joined_at`, `cancelled_at` |
| `payments` | `newId()` (20-hex) / `demo-*` | `joinEvent`, `submitPayment`, `verifyPayment`, `rejectPayment`, `refundPayment`, `applyProviderPayment` | `user_id == uid` or `isManager(org_id)` | Stores `org_id`, `event_id`, `participant_id`, `user_id`, `amount`, `currency`, `reference`, `status`, `upi_txn_ref`, `proof_path` |
| `txn_locks` | `${eventId}_${TXN}` | `submitPayment`, `rejectPayment`, `applyProviderPayment` | Denied | Prevents duplicate UPI transaction references per event |
| `payment_settings` | `orgId` | `createOrganization`, `savePaymentSettingsAction` | Denied | Stores `upi_id`, `payee_name`, `qr_image_path`, `instructions`, `preferred_method` |
| `webhook_events` | `${provider}_${eventId}` | `POST /api/webhooks/payments` | Denied | Idempotency ledger for provider webhooks |
| `expenses` | `newId()` (20-hex) / `demo-*` | `addExpenseAction`, `deleteExpenseAction` | Denied | Stores `org_id`, `event_id`, `category`, `description`, `amount`, `purchase_date`, `paid_by`, `attachments` |
| `prep_tasks` | `newId()` (20-hex) / `demo-*` | `addTaskAction`, `toggleTaskAction`, `deleteTaskAction` | Denied | Stores `org_id`, `event_id`, `kind`, `title`, `quantity`, `is_done`, `sort_order` |
| `notifications` | `newId()` (20-hex) | `notify()`, `markNotificationReadAction`, `markAllReadAction` | `user_id == uid` | Stores `org_id`, `event_id`, `user_id`, `type`, `title`, `body`, `link`, `read_at`, `created_at` |
| `activity_logs` | `newId()` (20-hex) | `log()`, `setPrepStage`, `submitPayment`, `sendDeadlineReminders` | Denied | Audit trail of org & event actions |
| `counters` | `ev_${orgId}_${year}` | `createEvent` | Denied | Sequential counter for `EVT-YYYY-NNN` codes |
| `dish_categories` | *(unused)* | None | Denied | Defined in `C.dishCategories` only; no writes or reads |
| `saved_dishes` | *(unused)* | None | Denied | Defined in `C.savedDishes` only; no writes or reads |

---

## 2. Required Schema, Validation, & Index Changes

### 2.1 Validation Schema Updates (`src/lib/validations/index.ts`) — Phase 1
- **Change:** Replace `z.string().uuid()` with `firestoreIdSchema` (`z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/)`) on:
  - `submitPaymentSchema.payment_id`
  - `rejectSchema.payment_id`
  - `expenseSchema.event_id`
  - `expenseSchema.paid_by`
  - `taskSchema.event_id`
- **Reason:** Current `.uuid()` rules reject `newId()` (20-char hex) and Firebase UIDs (`F-01`).

### 2.2 `events` Document Additions — Phase 1 & Phase 3
| Field | Type | Purpose | Phase |
| :--- | :--- | :--- | :--- |
| `deadline_reminder_sent_at` | `string \| null` | Optional idempotency marker to avoid scanning `activity_logs` per open event in `sendDeadlineReminders()` (`F-03`). | Phase 1 / 3 |

### 2.3 `organizations` Document Additions — Phase 2 / Phase 4
| Field | Type | Purpose | Phase |
| :--- | :--- | :--- | :--- |
| `default_currency` | `"INR" \| "USD" \| "EUR" \| "GBP" \| "AED"` | Optional org-level default currency for event creation and dashboard display (`F-04`). | Phase 2 / 4 |

### 2.4 Composite Indexes (`firestore.indexes.json`) — Phase 3
Currently `firestore.indexes.json` is empty (`{ "indexes": [], "fieldOverrides": [] }`). To support server-side `.orderBy()` and `.limit()` without full-collection scans (`F-05`, `F-06`), add the following composite indexes:

```json
{
  "indexes": [
    {
      "collectionGroup": "events",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "org_id", "order": "ASCENDING" },
        { "fieldPath": "event_date", "order": "DESCENDING" }
      ]
    },
    {
      "collectionGroup": "payments",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "org_id", "order": "ASCENDING" },
        { "fieldPath": "created_at", "order": "DESCENDING" }
      ]
    },
    {
      "collectionGroup": "payments",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "user_id", "order": "ASCENDING" },
        { "fieldPath": "org_id", "order": "ASCENDING" },
        { "fieldPath": "created_at", "order": "DESCENDING" }
      ]
    },
    {
      "collectionGroup": "notifications",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "user_id", "order": "ASCENDING" },
        { "fieldPath": "created_at", "order": "DESCENDING" }
      ]
    },
    {
      "collectionGroup": "notifications",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "user_id", "order": "ASCENDING" },
        { "fieldPath": "read_at", "order": "ASCENDING" }
      ]
    },
    {
      "collectionGroup": "activity_logs",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "org_id", "order": "ASCENDING" },
        { "fieldPath": "created_at", "order": "DESCENDING" }
      ]
    },
    {
      "collectionGroup": "activity_logs",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "event_id", "order": "ASCENDING" },
        { "fieldPath": "created_at", "order": "DESCENDING" }
      ]
    },
    {
      "collectionGroup": "activity_logs",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "event_id", "order": "ASCENDING" },
        { "fieldPath": "action", "order": "ASCENDING" }
      ]
    },
    {
      "collectionGroup": "participants",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "event_id", "order": "ASCENDING" },
        { "fieldPath": "status", "order": "ASCENDING" }
      ]
    }
  ],
  "fieldOverrides": []
}
```

### 2.5 Dead Collection Cleanup — Phase 4
- Remove unused `dishCategories` (`dish_categories`) and `savedDishes` (`saved_dishes`) from `C` in `src/lib/db/core.ts` unless Dish Catalog is scoped for a future release.
