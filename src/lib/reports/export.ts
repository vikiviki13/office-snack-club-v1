import { csvEscape } from "@/lib/utils/format";
import { computeEventSettlement, fromMinor, toMinor } from "@/lib/stats";
import type {
  EventSettlement,
  Expense,
  IngredientRecord,
  Payment,
  PrepChecklistItem,
  PrepTask,
  Profile,
  RefundRecord,
  SnackEvent,
} from "@/types";
import type { ParticipantRow } from "@/lib/stats";

export type ReportCategoryKey =
  | "events"
  | "participants"
  | "attendance"
  | "payments"
  | "refunds"
  | "expenses"
  | "reimbursements"
  | "preparation"
  | "inventory"
  | "settlement";

export const REPORT_CATEGORIES: { key: ReportCategoryKey; label: string }[] = [
  { key: "events", label: "Event Reports" },
  { key: "participants", label: "Participant Reports" },
  { key: "attendance", label: "Attendance Reports" },
  { key: "payments", label: "Payment Reports" },
  { key: "refunds", label: "Refund Reports" },
  { key: "expenses", label: "Expense Reports" },
  { key: "reimbursements", label: "Reimbursement Reports" },
  { key: "preparation", label: "Food Preparation Reports" },
  { key: "inventory", label: "Inventory Reports" },
  { key: "settlement", label: "Financial Settlement Reports" },
];

export interface ReportFilters {
  report?: ReportCategoryKey;
  from?: string;
  to?: string;
  eventId?: string;
  dept?: string;
  status?: string;
  category?: string;
  method?: string;
}

export interface ReportDataset {
  events: SnackEvent[];
  participantsByEvent: Map<string, ParticipantRow[]>;
  payments: (Payment & { id: string })[];
  refunds: RefundRecord[];
  expenses: Expense[];
  ingredients: IngredientRecord[];
  tasks: PrepTask[];
  checklists: PrepChecklistItem[];
  settlements: EventSettlement[];
  usersById: Map<string, Profile>;
}

export interface ReportResult {
  title: string;
  headers: string[];
  rows: (string | number)[][];
}

export function buildReportData(data: ReportDataset, filters: ReportFilters): ReportResult {
  const kind = filters.report ?? "events";
  const eventMap = new Map(data.events.map((e) => [e.id, e]));

  const filteredEvents = data.events.filter((e) => {
    if (filters.eventId && filters.eventId !== "all" && e.id !== filters.eventId) return false;
    if (filters.from && e.event_date < filters.from) return false;
    if (filters.to && e.event_date > filters.to) return false;
    if (filters.category && filters.category !== "all" && (e.category ?? "snacks") !== filters.category) return false;
    if (filters.status && filters.status !== "all" && kind === "events" && e.status !== filters.status) return false;
    if (filters.method && filters.method !== "all" && kind === "events" && e.payment_method !== filters.method) return false;
    return true;
  });
  const allowedEventIds = new Set(filteredEvents.map((e) => e.id));

  if (kind === "events") {
    return {
      title: "Event Operations Report",
      headers: ["Code", "Event", "Dish", "Date", "Category", "Status", "Joined", "Checked In", "Food Categories", "Prep Tasks Done"],
      rows: filteredEvents.map((e) => {
        const parts = data.participantsByEvent.get(e.id) ?? [];
        const joined = parts.filter((p) => p.status === "joined").length;
        const checkedIn = parts.filter((p) => p.status === "joined" && p.attendance_status === "checked_in").length;
        const evTasks = data.tasks.filter((t) => t.event_id === e.id);
        const doneTasks = evTasks.filter((t) => t.is_done || t.status === "completed").length;
        return [
          e.code,
          e.title,
          e.dish_name,
          e.event_date,
          e.category ?? "snacks",
          e.status,
          joined,
          checkedIn,
          (e.food_plan ?? []).length,
          `${doneTasks}/${evTasks.length}`,
        ];
      }),
    };
  }

  if (kind === "participants" || kind === "attendance") {
    const rows: (string | number)[][] = [];
    for (const e of filteredEvents) {
      for (const p of data.participantsByEvent.get(e.id) ?? []) {
        if (filters.dept && filters.dept !== "all" && (p.profiles?.department ?? "") !== filters.dept) continue;
        if (filters.status && filters.status !== "all") {
          const st = kind === "attendance" ? (p.attendance_status ?? "not_checked_in") : p.status;
          if (st !== filters.status) continue;
        }
        if (kind === "participants") {
          rows.push([
            e.dish_name,
            p.profiles?.full_name ?? "Participant",
            p.profiles?.employee_id ?? "",
            p.profiles?.department ?? "",
            p.status,
            p.dietary_preference ?? "",
            p.allergies ?? "",
            p.distribution_status ?? "pending",
          ]);
        } else {
          rows.push([
            e.dish_name,
            e.event_date,
            p.profiles?.full_name ?? "Participant",
            p.profiles?.department ?? "",
            p.status,
            p.attendance_status ?? "not_checked_in",
            p.checked_in_at ?? "",
          ]);
        }
      }
    }
    return kind === "participants"
      ? {
          title: "Participant Report",
          headers: ["Event", "Name", "Employee ID", "Department", "Registration", "Dietary Preference", "Allergies", "Distribution"],
          rows,
        }
      : {
          title: "Attendance Report",
          headers: ["Event", "Date", "Participant", "Department", "Registration", "Attendance", "Checked In At"],
          rows,
        };
  }

  if (kind === "payments") {
    const pays = data.payments.filter((p) => {
      if (!allowedEventIds.has(p.event_id)) return false;
      if (filters.status && filters.status !== "all" && p.status !== filters.status) return false;
      if (filters.method && filters.method !== "all") {
        const m = p.provider && p.provider !== "manual" ? "automated" : "manual";
        if (m !== filters.method) return false;
      }
      if (filters.dept && filters.dept !== "all" && (data.usersById.get(p.user_id)?.department ?? "") !== filters.dept) return false;
      return true;
    });
    return {
      title: "Payment Report",
      headers: ["Reference", "Event", "Participant", "Amount", "Currency", "Status", "Method", "UTR", "Submitted At"],
      rows: pays.map((p) => [
        p.reference,
        eventMap.get(p.event_id)?.dish_name ?? p.event_id,
        data.usersById.get(p.user_id)?.full_name ?? p.user_id,
        p.amount,
        p.currency,
        p.status,
        p.provider ?? "manual",
        p.upi_txn_ref ?? "",
        p.submitted_at ?? "",
      ]),
    };
  }

  if (kind === "refunds") {
    const rfs = data.refunds.filter((r) => {
      if (!allowedEventIds.has(r.event_id)) return false;
      if (filters.status && filters.status !== "all" && r.status !== filters.status) return false;
      return true;
    });
    return {
      title: "Refund Report",
      headers: ["Payment Ref", "Event", "Participant", "Amount", "Currency", "Mode", "Status", "Refund Ref", "Reason", "Completed At"],
      rows: rfs.map((r) => [
        r.payment_reference,
        eventMap.get(r.event_id)?.dish_name ?? r.event_id,
        data.usersById.get(r.user_id)?.full_name ?? r.user_id,
        r.amount,
        r.currency,
        r.mode,
        r.status,
        r.refund_reference ?? "",
        r.reason,
        r.completed_at ?? "",
      ]),
    };
  }

  if (kind === "expenses" || kind === "reimbursements") {
    const exps = data.expenses.filter((x) => {
      if (!allowedEventIds.has(x.event_id)) return false;
      if (filters.category && filters.category !== "all" && x.category !== filters.category) return false;
      if (filters.method && filters.method !== "all" && (x.payment_method ?? "upi") !== filters.method) return false;
      if (filters.status && filters.status !== "all") {
        const st = kind === "reimbursements" ? (x.payment_status ?? "unpaid") : (x.approval_status ?? "approved");
        if (st !== filters.status) return false;
      }
      if (kind === "reimbursements" && !x.paid_by) return false;
      return true;
    });
    if (kind === "expenses") {
      return {
        title: "Expense Report",
        headers: ["Date", "Event", "Category", "Description", "Amount", "Method", "Approval", "Reimbursement"],
        rows: exps.map((x) => [
          x.purchase_date,
          eventMap.get(x.event_id)?.dish_name ?? x.event_id,
          x.category,
          x.description,
          x.amount,
          x.payment_method ?? "upi",
          x.approval_status ?? "approved",
          x.payment_status ?? "unpaid",
        ]),
      };
    }
    return {
      title: "Reimbursement Report",
      headers: ["Event", "Paid By", "Description", "Approved", "Reimbursed", "Outstanding", "Status", "Payout Ref", "Payout Date"],
      rows: exps.map((x) => {
        const app = x.approved_amount ?? x.amount;
        const reimb = x.reimbursed_amount ?? 0;
        const out = Math.max(0, fromMinor(toMinor(app) - toMinor(reimb)));
        return [
          eventMap.get(x.event_id)?.dish_name ?? x.event_id,
          x.paid_by ? data.usersById.get(x.paid_by)?.full_name ?? x.paid_by : "",
          x.description,
          app,
          reimb,
          out,
          x.payment_status ?? "unpaid",
          x.reimbursement_reference ?? "",
          x.reimbursement_date ?? "",
        ];
      }),
    };
  }

  if (kind === "preparation") {
    return {
      title: "Food Preparation Report",
      headers: ["Code", "Event", "Stage", "Tasks Completed", "Blocked Tasks", "Checklist Done", "Mandatory Pending"],
      rows: filteredEvents.map((e) => {
        const evTasks = data.tasks.filter((t) => t.event_id === e.id);
        const done = evTasks.filter((t) => t.is_done || t.status === "completed").length;
        const blocked = evTasks.filter((t) => t.status === "blocked").length;
        const checks = data.checklists.filter((c) => c.event_id === e.id);
        const checksDone = checks.filter((c) => c.is_done).length;
        const mandLeft = checks.filter((c) => c.mandatory && !c.is_done).length;
        return [e.code, e.dish_name, e.prep_stage, `${done}/${evTasks.length}`, blocked, `${checksDone}/${checks.length}`, mandLeft];
      }),
    };
  }

  if (kind === "inventory") {
    const ings = data.ingredients.filter((i) => !filters.category || filters.category === "all" || i.category === filters.category);
    return {
      title: "Inventory Report",
      headers: ["Ingredient", "Category", "Available Qty", "Unit", "Min Stock", "Low Stock?", "Est. Unit Price", "Supplier"],
      rows: ings.map((i) => [
        i.name,
        i.category,
        i.available_qty,
        i.unit,
        i.min_stock_level,
        i.available_qty <= i.min_stock_level ? "YES" : "NO",
        i.estimated_unit_price,
        i.supplier ?? "",
      ]),
    };
  }

  // Financial Settlement Report
  return {
    title: "Financial Settlement Report",
    headers: [
      "Code",
      "Event",
      "Currency",
      "Expected",
      "Verified",
      "Refunds",
      "Net Collection",
      "Approved Expenses",
      "Paid Outflows",
      "Unpaid Obligations",
      "Available Balance",
      "Settlement Status",
    ],
    rows: filteredEvents.map((e) => {
      const evPays = data.payments.filter((p) => p.event_id === e.id);
      const evRfs = data.refunds.filter((r) => r.event_id === e.id);
      const evExps = data.expenses.filter((x) => x.event_id === e.id);
      const latest = data.settlements.filter((s) => s.event_id === e.id).sort((a, b) => b.version - a.version)[0];
      const m = latest?.status === "closed" ? latest.snapshot : computeEventSettlement(evPays, evRfs, evExps).metrics;
      return [
        e.code,
        e.dish_name,
        e.currency,
        m.expectedCollection,
        m.verifiedPayments,
        m.completedRefunds,
        m.netCollection,
        m.approvedExpenses,
        m.paidExpenses,
        m.outstandingObligations,
        m.availableBalance,
        latest?.status ?? "not_started",
      ];
    }),
  };
}

export function toCsv(report: ReportResult): string {
  const lines = [report.headers.map(csvEscape).join(",")];
  for (const row of report.rows) {
    lines.push(row.map(csvEscape).join(","));
  }
  return lines.join("\r\n");
}

function xmlEscape(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function toExcelXml(report: ReportResult): string {
  const head = `<tr>${report.headers.map((h) => `<th>${xmlEscape(h)}</th>`).join("")}</tr>`;
  const body = report.rows.map((r) => `<tr>${r.map((c) => `<td>${xmlEscape(c)}</td>`).join("")}</tr>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns:x="urn:schemas-microsoft-com:office:excel">
<head><meta charset="utf-8" /><title>${xmlEscape(report.title)}</title></head>
<body><table><thead>${head}</thead><tbody>${body}</tbody></table></body>
</html>`;
}

function pdfEscape(s: string): string {
  return s.replace(/[^\x20-\x7E]/g, "?").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/** Generates a valid, dependency-free single/multi-line PDF 1.4 document. */
export function toSimplePdf(report: ReportResult, orgName: string): Uint8Array {
  const lines: string[] = [
    `${report.title} - ${orgName}`,
    `Generated: ${new Date().toISOString().slice(0, 19).replace("T", " ")} UTC`,
    report.headers.join(" | "),
    "-".repeat(80),
    ...report.rows.slice(0, 45).map((r) => r.map((c) => String(c ?? "")).join(" | ").slice(0, 100)),
  ];
  if (report.rows.length > 45) lines.push(`... and ${report.rows.length - 45} more rows (export CSV/Excel for full dataset).`);

  const contentOps = [
    "BT",
    "/F1 9 Tf",
    "40 760 Td",
    "14 TL",
    ...lines.map((l, idx) => (idx === 0 ? `(${pdfEscape(l)}) Tj` : `T* (${pdfEscape(l)}) Tj`)),
    "ET",
  ].join("\n");

  const objects: string[] = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj",
    "4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj",
    `5 0 obj << /Length ${Buffer.byteLength(contentOps, "utf8")} >> stream\n${contentOps}\nendstream endobj`,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += obj + "\n";
  }
  const xrefPos = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, "utf8");
}
