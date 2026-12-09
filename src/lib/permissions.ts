import type { ApprovalHierarchyConfig, OrgRole } from "@/types";

export type Capability =
  | "event.create"
  | "event.approve"
  | "event.manage"
  | "event.close"
  | "participant.manage"
  | "payment.verify"
  | "payment.configure"
  | "refund.approve"
  | "expense.create"
  | "expense.approve"
  | "expense.manage"
  | "reimbursement.process"
  | "food.plan"
  | "inventory.manage"
  | "task.assign"
  | "settlement.manage"
  | "report.view"
  | "member.invite"
  | "member.manage"
  | "org.settings";

export const ROLE_LABELS: Record<OrgRole, string> = {
  owner: "Organization Owner",
  admin: "Organization Admin",
  organizer: "Event Manager",
  finance_manager: "Finance Manager",
  payment_verifier: "Payment Verifier",
  food_coordinator: "Food Coordinator",
  preparation_team: "Preparation Team",
  participant: "Employee / Participant",
};

const ALL_CAPABILITIES: Capability[] = [
  "event.create",
  "event.approve",
  "event.manage",
  "event.close",
  "participant.manage",
  "payment.verify",
  "payment.configure",
  "refund.approve",
  "expense.create",
  "expense.approve",
  "expense.manage",
  "reimbursement.process",
  "food.plan",
  "inventory.manage",
  "task.assign",
  "settlement.manage",
  "report.view",
  "member.invite",
  "member.manage",
  "org.settings",
];

const MATRIX: Record<OrgRole, Capability[]> = {
  owner: ALL_CAPABILITIES,
  admin: ALL_CAPABILITIES,
  organizer: [
    "event.create",
    "event.manage",
    "participant.manage",
    "payment.verify",
    "expense.create",
    "expense.manage",
    "food.plan",
    "inventory.manage",
    "task.assign",
    "report.view",
    "member.invite",
  ],
  finance_manager: [
    "payment.verify",
    "payment.configure",
    "refund.approve",
    "expense.create",
    "expense.approve",
    "expense.manage",
    "reimbursement.process",
    "settlement.manage",
    "event.close",
    "report.view",
  ],
  payment_verifier: ["payment.verify", "report.view"],
  food_coordinator: ["food.plan", "inventory.manage", "task.assign", "expense.create", "report.view"],
  preparation_team: ["task.assign", "food.plan"],
  participant: [],
};

/** Server-enforced capability check (also used for UI convenience). */
export function can(role: OrgRole | null | undefined, cap: Capability, isSuperAdmin = false): boolean {
  if (isSuperAdmin) return true;
  return role ? (MATRIX[role] ?? []).includes(cap) : false;
}

export const isManager = (role: OrgRole | null | undefined, isSuperAdmin = false): boolean =>
  isSuperAdmin || (Boolean(role) && role !== "participant");

export const DEFAULT_APPROVAL_HIERARCHY: ApprovalHierarchyConfig = {
  event_approval_roles: ["owner", "admin"],
  expense_approval_roles: ["owner", "admin", "finance_manager"],
  refund_approval_roles: ["owner", "admin", "finance_manager"],
  settlement_approval_roles: ["owner", "admin", "finance_manager"],
};

export function canApproveWithHierarchy(
  role: OrgRole | "super" | null | undefined,
  kind: keyof ApprovalHierarchyConfig,
  hierarchy?: ApprovalHierarchyConfig,
): boolean {
  if (role === "super" || role === "owner") return true;
  if (!role || role === "participant") return false;
  const allowed = hierarchy?.[kind]?.length ? hierarchy[kind] : DEFAULT_APPROVAL_HIERARCHY[kind];
  return allowed.includes(role);
}
