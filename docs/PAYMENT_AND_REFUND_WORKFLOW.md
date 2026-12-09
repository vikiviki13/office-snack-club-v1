# Payment Verification, Reconciliation & Refund Workflow

> **Modules:** `src/lib/db/ops.ts`, `src/lib/stats.ts`, `src/features/payments/actions.ts`, `src/app/(dashboard)/payments/page.tsx`, `src/app/(dashboard)/events/[id]/payments/page.tsx`  
> **Updated:** 2026-12-09

---

## 1. Payment Lifecycle & Submission History

```mermaid
stateDiagram-v2
    [*] --> pending : "Participant joins paid event"
    pending --> awaiting_verification : "submitPayment (UTR + optional proof)"
    awaiting_verification --> paid : "verifyPayment (Manager/Admin)"
    awaiting_verification --> rejected : "rejectPayment / requestResubmission (reason required)"
    rejected --> awaiting_verification : "Participant resubmits new UTR"
    pending --> paid : "applyProviderPayment (Signed webhook)"
    pending --> expired : "Collection closed / Participant left"
    paid --> refunded : "completeRefund / refundPayment"
```

- **Immutable History (`submission_history`):** Every submission, verification, rejection, resubmission request, refund request, and refund completion appends a `PaymentHistoryEntry` to `payment.submission_history` without overwriting prior entries.
- **Self-Verification Guard:** Organizers cannot verify their own payments (`verifyPayment` requires another organizer or an organization `admin`).

---

## 2. Duplicate UTR Protection

`submitPayment()` and `applyProviderPayment()` acquire **two** atomic locks in `txn_locks` inside the Firestore transaction:
1. **Event-level lock:** `${event_id}_${TXN}`
2. **Organization-level lock:** `org_${org_id}_${TXN}`

- If either lock is held by a different payment, the submission is rejected and a `payment.duplicate_attempt` record is written to `activity_logs` with `scope: "event" | "organization"`.
- When a payment is rejected or resubmission is requested, both locks for that rejected UTR are released so the participant can submit a corrected reference while preserving the rejected UTR in `submission_history`.

---

## 3. Independent Refund Workflow

Refunds are stored as independent documents in the `refunds` collection (`RefundRecord`) and separated from the payment status until completion:

```mermaid
stateDiagram-v2
    [*] --> requested : "requestRefund (Manager)"
    requested --> approved : "approveRefund (Admin only)"
    requested --> rejected : "rejectRefund (Admin only)"
    approved --> processing : "processRefund (Manager)"
    approved --> completed : "completeRefund (Manager + Refund Ref)"
    processing --> completed : "completeRefund (Manager + Refund Ref)"
    processing --> failed : "failRefund (Manager + Reason)"
```

> [!IMPORTANT]
> **Manual vs. Provider Refunds:** All refunds created in the app default to `mode: "manual"`. Marking a refund `completed` records an offline UPI/bank transfer reference and updates `payment.status = "refunded"` — **it does not automatically transfer money.**

---

## 4. Decimal-Safe Financial Calculations

`summarizePaymentLedger()` in `src/lib/stats.ts` converts all amounts to integer minor units (`toMinor` / `fromMinor`) before summing or subtracting:
- **Gross Verified Collection:** `paid` + `refunded` payments (never includes `pending`, `awaiting_verification`, or `rejected`).
- **Total Refunds Completed:** Sum of `refunds` where `status === "completed"`.
- **Net Collection:** `grossVerified - totalRefundsCompleted`.
- **Outstanding Amount:** `max(0, expectedCollection - netCollection)`.

---

## 5. Participant Notifications

Participants receive in-app notifications for:
- `payment_submitted_user` — Confirmation when they submit a UTR.
- `payment_verified` — When verified by an organizer or provider webhook.
- `payment_rejected` — When rejected with a reason.
- `payment_resubmission_requested` — When resubmission is requested with a reason.
- `refund_initiated` — When a refund request is created.
- `refund_completed` — When a refund is marked completed.
