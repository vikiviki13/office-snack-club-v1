# Event Lifecycle — Office Snack Club

> **Module:** `src/lib/events/lifecycle.ts` & `src/lib/db/ops.ts`  
> **Updated:** 2026-12-09

---

## 1. Centralized State Machine

All event status transitions are validated on the server by `validateTransition()` in `src/lib/events/lifecycle.ts` and executed atomically inside `transition()` in `src/lib/db/ops.ts`.

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> pending_approval : "requires_approval = true"
    draft --> published : "requires_approval = false"
    draft --> open_for_joining : "Direct publish & open"
    draft --> cancelled

    pending_approval --> approved : "Admin only"
    pending_approval --> draft : "Return / withdraw"
    pending_approval --> cancelled

    approved --> published
    approved --> open_for_joining
    approved --> draft
    approved --> cancelled

    published --> open_for_joining
    published --> draft
    published --> cancelled

    open_for_joining --> collection_closing
    open_for_joining --> collection_closed
    open_for_joining --> cancelled

    collection_closing --> open_for_joining
    collection_closing --> collection_closed
    collection_closing --> cancelled

    collection_closed --> payment_reconciliation
    collection_closed --> food_planning
    collection_closed --> preparation_started
    collection_closed --> open_for_joining : "Reopen"
    collection_closed --> cancelled

    payment_reconciliation --> food_planning
    payment_reconciliation --> preparation_started
    payment_reconciliation --> cancelled

    food_planning --> preparation_started
    food_planning --> cancelled

    preparation_started --> snacks_ready
    preparation_started --> cancelled

    snacks_ready --> distribution_completed
    snacks_ready --> completed
    snacks_ready --> cancelled

    distribution_completed --> financial_reconciliation
    distribution_completed --> completed
    distribution_completed --> closed

    financial_reconciliation --> closed
    financial_reconciliation --> completed

    completed --> closed
    cancelled --> draft : "Reopen as draft"
    closed --> [*]
```

---

## 2. Backward Compatibility Mapping

Existing events created prior to the extended lifecycle remain 100% compatible:
- `draft`, `published`, `open_for_joining`, `collection_closing`, `collection_closed`, `preparation_started`, `snacks_ready`, `completed`, and `cancelled` retain their exact string values.
- Events without `requires_approval` (or `requires_approval: false`) can continue to transition directly `draft -> published -> open_for_joining` or `draft -> open_for_joining`.
- Events with `requires_approval: true` must pass through `pending_approval -> approved` (approved by an organization `admin` or `super_admin`) before publishing.

---

## 3. Audit & Side Effects

Every transition:
1. Validates role authorization (`participant` is always denied; `pending_approval -> approved` requires `admin` or `super_admin`).
2. Appends a `StatusTransitionRecord` (`from`, `to`, `actor_id`, `timestamp`, `reason`) to `event.status_history`.
3. Writes a structured audit record to `activity_logs` (`entity_type: "event"`, `previous_state`, `new_state`, `reason`).
4. Atomically expires `pending` payments on `collection_closed` and restores `expired` payments on reopen (`open_for_joining`).
5. Fans out notifications in chunked batches (`<= 400` writes per batch via `commitInChunks`).
