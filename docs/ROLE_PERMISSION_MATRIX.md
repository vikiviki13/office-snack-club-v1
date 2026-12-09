# Role & Permission Matrix — Office Snack Club

> **Modules:** `src/lib/permissions.ts`, `src/lib/db/ops.ts`, `firestore.rules`  
> **Updated:** 2026-12-09

---

## 1. Organization Roles

| Role Key | Display Name | Summary |
| :--- | :--- | :--- |
| `owner` | Organization Owner | Full organization, financial, approval, and ownership control |
| `admin` | Organization Admin | Full operational, member, financial, and settings control |
| `organizer` | Event Manager | Event creation/management, participants, food planning, tasks, reports |
| `finance_manager` | Finance Manager | Payment verification, refund approval, expense approval, reimbursements, settlement, closure |
| `payment_verifier` | Payment Verifier | Payment verification and reports |
| `food_coordinator` | Food Coordinator | Food planning, inventory, task assignment, expense creation |
| `preparation_team` | Preparation Team | Preparation tasks, checklists, and food planning execution |
| `participant` | Employee / Participant | Join events, submit payments, view own history & notifications |

---

## 2. Capability Matrix

| Capability | `owner` / `admin` | `organizer` | `finance_manager` | `payment_verifier` | `food_coordinator` | `preparation_team` | `participant` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `event.create` / `event.manage` | ✅ | ✅ | — | — | — | — | — |
| `event.approve` | ✅ | Configurable | Configurable | — | — | — | — |
| `event.close` | ✅ | — | ✅ | — | — | — | — |
| `participant.manage` | ✅ | ✅ | — | — | — | — | — |
| `payment.verify` | ✅ | ✅ | ✅ | ✅ | — | — | — |
| `payment.configure` | ✅ | — | ✅ | — | — | — | — |
| `refund.approve` | ✅ | — | ✅ (or Configurable) | — | — | — | — |
| `expense.create` | ✅ | ✅ | ✅ | — | ✅ | — | — |
| `expense.approve` | ✅ | — | ✅ (or Configurable) | — | — | — | — |
| `reimbursement.process` | ✅ | — | ✅ | — | — | — | — |
| `food.plan` | ✅ | ✅ | — | — | ✅ | ✅ | — |
| `inventory.manage` | ✅ | ✅ | — | — | ✅ | — | — |
| `task.assign` | ✅ | ✅ | — | — | ✅ | ✅ | — |
| `settlement.manage` | ✅ | — | ✅ | — | — | — | — |
| `report.view` | ✅ | ✅ | ✅ | ✅ | ✅ | — | — |
| `member.invite` | ✅ | ✅ | — | — | — | — | — |
| `member.manage` | ✅ | — | — | — | — | — | — |
| `org.settings` | ✅ | — | — | — | — | — | — |

---

## 3. Configurable Approval Hierarchy & Safeguards

Organizations can customize `approval_hierarchy` in **Settings** (`event_approval_roles`, `expense_approval_roles`, `refund_approval_roles`, `settlement_approval_roles`).
- **Server-side Enforcement:** `assertCapability()` and `assertApprovalRole()` in `src/lib/db/ops.ts` enforce all checks on the server.
- **Anti-Privilege-Escalation:** Users cannot change their own role, non-owners cannot assign or modify `owner`, and the last `owner`/`admin` cannot be removed or demoted.
