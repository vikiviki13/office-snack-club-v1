# Food Planning, Inventory, Recipes & Preparation Workflow

> **Modules:** `src/lib/food/units.ts`, `src/lib/db/ops.ts`, `src/features/preparation/actions.ts`, `src/app/(dashboard)/inventory/page.tsx`, `src/app/(dashboard)/events/[id]/food-planning/page.tsx`, `src/app/(dashboard)/events/[id]/preparation/page.tsx`  
> **Updated:** 2026-12-09

---

## 1. Unit Conversions & Recipe Scaling

`src/lib/food/units.ts` provides validated unit conversions and proportional recipe scaling:
- **Supported Units:** `kg`, `g` (mass), `l`, `ml` (volume), `pcs`, `packets` (count).
- **Safe Conversions:** Converts `kg <-> g` and `l <-> ml`; rejects cross-dimension conversions (`kg -> ml`, `pcs -> g`) with `DomainError`.
- **Proportional Scaling:** `scaleQuantity(baseQty, baseServings, targetServings)` scales recipe ingredients to match confirmed/expected event portions.
- **Calculated vs. Approved Quantities:** `applyRecipeToEvent()` stores both `calculated_qty` (from recipe scaling) and `approved_qty` (manually adjustable by organizers in the Purchasing Workspace).

---

## 2. Inventory & Purchasing Flow

```mermaid
flowchart LR
    Inv["Org Inventory<br/>(ingredients)"] -->|"Check stock & convert units"| Scale["applyRecipeToEvent"]
    Rec["Reusable Recipe<br/>(recipes)"] --> Scale
    Scale -->|"Creates items as status: planned"| Pur["Purchasing Workspace<br/>(purchase_items)"]
    Pur -->|"Manual update: ordered -> purchased + actual_cost"| Done["Ready for Prep"]
```

- Adding a scaled recipe creates `purchase_items` with `status: "planned"` and computes `shortage_qty = max(0, approved_qty - available_qty)`.
- Items are **never** marked `purchased` automatically; organizers record `ordered` / `purchased` status, `supplier`, `purchase_date`, and `actual_cost`.

---

## 3. Preparation Tasks, 7-Category Checklists & Readiness Gate

- **Task Statuses:** `not_started`, `in_progress`, `blocked`, `completed` (with assignee, due date, and priority).
- **Reusable 7-Category Checklists (`prep_checklists`):** `ingredient_prep`, `cooking`, `packaging`, `hygiene`, `quality_inspection`, `serving_setup`, and `distribution_readiness`.
- **Mandatory Readiness Gate (`assertPreparationReady`):** Transitioning an event to `snacks_ready` via `setPrepStage()` or `setEventStatus()` is blocked on the server if any `mandatory` checklist item is incomplete or any preparation task is `blocked`.
