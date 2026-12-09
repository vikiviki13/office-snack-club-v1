# Firebase notes

## Architecture
* **Auth:** Firebase Authentication (email + password). The browser signs in with the Firebase SDK, then `POST /api/auth/session` swaps the fresh ID token for an **httpOnly session cookie** (`osc_session`, 5 days). Every server page and action verifies that cookie with the Admin SDK (`src/lib/auth.ts`).
* **Data:** Cloud Firestore. Collections: `users`, `organizations`, `memberships/{orgId_uid}`, `org_admin_guards/{orgId}`, `invitations`, `events`, `participants/{eventId_uid}`, `payments`, `txn_locks`, `payment_settings/{orgId}`, `webhook_events`, `expenses`, `prep_tasks`, `notifications`, `activity_logs`, `counters`, `dish_categories`, `saved_dishes`. Field names are snake_case.
* **Writes and authorization:** all writes run on the server with the Admin SDK (which bypasses Firestore rules) in `src/lib/db/ops.ts`, where each function checks the caller's role. Firestore rules therefore grant **no client writes at all**. Admin role changes use a shared per-organization guard document in Firestore transactions so concurrent changes cannot remove the final administrator.
* **Client reads:** only live-update listeners — own notifications, own/managed payments, managed participants — plus non-draft events for members (`firestore.rules`).
* **Files:** Firebase Storage, private. Uploaded by the server after type, size and file-signature checks; shown through short-lived signed URLs. `storage.rules` denies all client access.
* **Duplicate protection:** `participants/{eventId_uid}` makes double-joining impossible; hashed manual-reference locks and provider/transaction locks are created inside Firestore transactions. Provider webhook IDs map to hashed `webhook_events` document IDs and carry retry/processing state.
* **Indexes:** every query is equality-only, so no composite indexes are needed (`firestore.indexes.json` is empty).

## Roles
`memberships.role` = `admin | organizer | participant` per organization. Platform super admin = `users/{uid}.is_super_admin = true`, set by hand in the Firebase console (the app cannot grant it).

## Deploying rules
Paste `firestore.rules` into Firestore → Rules and `storage.rules` into Storage → Rules in the console, **or** `cp .firebaserc.example .firebaserc`, set your project id, `npx firebase-tools login`, then `npm run firebase:rules`.

## Costs and plans
Auth and Firestore have free quotas that comfortably cover an office. Firebase Storage may require the pay-as-you-go (Blaze) plan to create a bucket; check the console. Without Storage the app still works — only photo/screenshot/receipt uploads are unavailable (they show an error and nothing else breaks).

## Moving data
Fields are plain JSON; the Firestore export/import tools or the Admin SDK work for backups.
