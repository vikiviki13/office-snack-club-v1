import type { OrgRole } from "@/types";

export type Capability =
  | "event.create" | "event.manage" | "payment.verify" | "payment.configure" | "member.invite" | "member.manage"
  | "expense.manage" | "report.view" | "org.settings";

const MATRIX: Record<OrgRole, Capability[]> = {
  admin: ["event.create", "event.manage", "payment.verify", "payment.configure", "member.invite", "member.manage", "expense.manage", "report.view", "org.settings"],
  organizer: ["event.create", "event.manage", "payment.verify", "payment.configure", "member.invite", "expense.manage", "report.view"],
  participant: [],
};

/** UI convenience only. The database (RLS + SECURITY DEFINER functions) is the real enforcement point. */
export function can(role: OrgRole | null | undefined, cap: Capability, isSuperAdmin = false): boolean {
  if (isSuperAdmin) return true;
  return role ? MATRIX[role].includes(cap) : false;
}

export const isManager = (role: OrgRole | null | undefined, isSuperAdmin = false) => isSuperAdmin || role === "admin" || role === "organizer";
