# UI Consistency Report — Office Snack Club

> **Updated:** 2026-12-09  
> **Design Direction:** Modern Enterprise SaaS · Emerald Primary (`#059669`) · Slate Neutral Surfaces (`#F8FAFC`, `#FFFFFF`, `#0F172A`, `#E2E8F0`) · Inter + Urbanist Typography

---

## 1. Design Tokens (`src/app/globals.css`, `tailwind.config.ts`)

| Token Group | Light Mode | Dark Mode | Usage |
| :--- | :--- | :--- | :--- |
| **Primary Accent** | `#059669` (`--primary`) | `#10B981` | Primary CTAs, active nav, focus rings |
| **Background / Surface** | `#F8FAFC` / `#FFFFFF` | `#080D19` / `#0F172A` | App canvas & elevated cards |
| **Borders** | `#E2E8F0` (`--border`) | `#334155` | Subtle 1px card/table/input borders |
| **Text** | `#0F172A` / `#64748B` | `#F1F5F9` / `#94A3B8` | Primary & muted typography |
| **Semantic Status** | Success `#16A34A`, Warning `#F59E0B`, Danger `#DC2626` | Adjusted for dark contrast | Status badges, alerts, validation |
| **Elevation** | `shadow-card`, `shadow-elevated` | `shadow-card`, `shadow-elevated` | Restrained depth on cards & menus |
| **Radius** | `rounded-xl` (`0.875rem`), `rounded-2xl` (`1.125rem`) | Same | Consistent buttons, inputs, cards |

---

## 2. Reusable Component Library (`src/components/`)

- **Primitives (`src/components/ui/`):**
  - `button.tsx` — Variants: `default`, `secondary`, `outline`, `ghost`, `danger`, `soft`; Sizes: `default`, `sm`, `lg`, `icon`.
  - `card.tsx` — `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`.
  - `input.tsx` — `Input`, `Select`, `Textarea`.
  - `field.tsx` — `Field` with accessible label, error, and hint wiring.
  - `badge.tsx` — `Badge` (`neutral`, `success`, `warning`, `danger`, `brand`).
  - `dialog.tsx` — `Dialog` & `ConfirmDialog` (Escape key handling, `role="dialog"`, `aria-modal="true"`).
  - `table.tsx` — Responsive `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell`.
  - `alert.tsx` — `Alert` (`info`, `success`, `warning`, `danger`) with `role="alert" | "status"`.
  - `skeleton.tsx` — `Skeleton` & `CardSkeleton` (used in `src/app/(dashboard)/loading.tsx`).
  - `pagination.tsx` — `Pagination` with accessible `<nav aria-label="Pagination">`.
- **Shared (`src/components/shared/`):**
  - `PageHeader`, `Stat`, `EmptyState`, `Flash`, `Breadcrumbs`, `EventStatusBadge`, `PaymentStatusBadge`, `DemoBadge`, `SubmitButton`, `CopyButton`, `ThemeToggle`.

---

## 3. Application Shell & Screen Consistency

| Screen / Area | Layout & Navigation | Accessibility & Responsiveness | Status |
| :--- | :--- | :--- | :--- |
| **AppShell (`app-shell.tsx`)** | Sticky sidebar + header with Quick Search, Notification Bell, Org Switcher, User Menu, Breadcrumbs, Mobile BottomNav | `aria-current="page"`, keyboard focus rings (`:focus-visible`), `pb-safe`/`pt-safe` | Verified |
| **Dashboard (`dashboard/page.tsx`)** | 8 KPI cards, 4 Operational Queues, Financial Trends, Event-wise Table, Recent Transactions/Activity | Currency-safe formatting, `Table` horizontal scroll on mobile, no misleading mixed totals | Verified |
| **Events Workspace & Calendar** | Status tabs, Search/Category/Sort bar, Pagination, Monthly Calendar grid | Responsive 2-col cards, accessible tablist | Verified |
| **6-Step Event Wizard** | Step indicator, per-step validation, Template loader, Review & Publish | Field-level errors, keyboard-navigable steps | Verified |
| **Event Details (10 Tabs)** | Unified `EventTabs` (Overview, Participants, Payments, Food Planning, Preparation, Expenses, Distribution, Settlement, Reports, Activity) | Horizontal scrollable tab bar on mobile | Verified |
| **Payments, Expenses, Inventory** | Consistent `PageHeader`, KPI `Stat` grid, `Card` sections, `Badge` status tones | Explicit manual-refund & UPI-verification notices | Verified |
