# Event Financial Settlement & Closure

> **Modules:** `src/lib/stats.ts` (`computeEventSettlement`), `src/lib/db/ops.ts` (`saveSettlementReview`, `finalizeAndCloseSettlement`), `src/app/(dashboard)/events/[id]/settlement/page.tsx`  
> **Updated:** 2026-12-09

---

## 1. Accounting Formulas (Decimal-Safe Minor Units)

All settlement figures are computed in integer minor units (`toMinor` / `fromMinor`) in `computeEventSettlement()`:

- **Net Collection** = `Verified Payments` − `Completed Refunds`
- **Outstanding Financial Obligations** = `max(0, Approved Expenses − Paid Expenses)`
- **Available Cash Balance** = `Net Collection` − `Actual Event Outflows (Paid Expenses & Reimbursements)`
- **Reconciled Financial Position** = `Net Collection` − `Approved Expenses`

> [!IMPORTANT]
> **Surplus Policy:** A positive remaining balance is **never** labeled "profit" and is **never** distributed automatically. The settlement workspace reports the reconciled financial position so organization administrators can decide how to handle any surplus.

---

## 2. Settlement Statuses & Versioning

Statuses: `not_started` → `in_progress` → `pending_review` → `reconciliation_required` → `reconciled` → `closed`.

- Every review or closure writes a new immutable document to `event_settlements` with `version = previousMax + 1`, preserving `snapshot`, `discrepancies`, `notes`, `exception_reason`, `reviewed_by`, `approved_by`, and `closed_at`.
- Once `status === "closed"`, the settlement is locked: `saveSettlementReview()` and `finalizeAndCloseSettlement()` reject further edits, and the UI displays the frozen `snapshot`.

---

## 3. Closure Requirements

Before an organization `admin` can finalize and close an event settlement:
1. **Payments:** Zero payments in `awaiting_verification`.
2. **Refunds:** Zero refunds in `requested`, `approved`, or `processing`.
3. **Expenses:** Zero expenses in `draft`, `submitted`, or `pending_approval`.
4. **Documented Exceptions:** If `outstandingObligations > 0` or `discrepancies` are recorded, an explicit `exception_reason` (`>= 5` characters) is mandatory.
