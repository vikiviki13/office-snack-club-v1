import { describe, expect, it } from "vitest";
import { buildReportData, toCsv, toExcelXml, toSimplePdf, type ReportDataset } from "@/lib/reports/export";
import type { Profile, SnackEvent } from "@/types";

const sampleEvent: SnackEvent = {
  id: "ev1",
  org_id: "org1",
  code: "EVT-2026-001",
  title: "Friday Snacks",
  dish_name: "Onion Bajji",
  dish_description: null,
  dish_photo_path: null,
  event_date: "2026-12-09",
  contribution_amount: 30,
  currency: "INR",
  collection_deadline: "2026-12-09T10:00:00Z",
  serving_time: "2026-12-09T11:00:00Z",
  location: "Cafeteria",
  max_participants: 50,
  organizer_id: "u1",
  description: null,
  special_instructions: null,
  visibility: "organization",
  payment_method: "manual",
  status: "completed",
  prep_stage: "distribution_completed",
  complimentary_portions: 0,
  share_token: "tok",
  is_demo: false,
  created_at: "2026-12-01T00:00:00Z",
};

const sampleUser: Profile = {
  id: "u1",
  full_name: "Arun",
  email: "arun@example.com",
  phone: null,
  avatar_url: null,
  is_super_admin: false,
  employee_id: "EMP-1",
  department: "Engineering",
};

const dataset: ReportDataset = {
  events: [sampleEvent],
  participantsByEvent: new Map([
    [
      "ev1",
      [
        {
          id: "ev1_u1",
          user_id: "u1",
          status: "joined",
          joined_at: "2026-12-05T00:00:00Z",
          attendance_status: "checked_in",
          checked_in_at: "2026-12-09T11:05:00Z",
          dietary_preference: "vegetarian",
          distribution_status: "distributed",
          profiles: { full_name: "Arun", email: "arun@example.com", phone: null, employee_id: "EMP-1", department: "Engineering" },
          payment: null,
        },
      ],
    ],
  ]),
  payments: [
    {
      id: "p1",
      org_id: "org1",
      event_id: "ev1",
      participant_id: "ev1_u1",
      user_id: "u1",
      amount: 30,
      currency: "INR",
      reference: "OSC-2026-001-ARUN",
      status: "paid",
      upi_txn_ref: "402188773311",
      proof_path: null,
      submitted_at: "2026-12-05T01:00:00Z",
      verified_at: "2026-12-05T02:00:00Z",
      rejection_reason: null,
      is_demo: false,
      created_at: "2026-12-05T00:00:00Z",
    },
  ],
  refunds: [],
  expenses: [
    {
      id: "x1",
      event_id: "ev1",
      category: "ingredients",
      description: "=SUM(1,2) Onions",
      amount: 20,
      purchase_date: "2026-12-09",
      paid_by: "u1",
      notes: null,
      approval_status: "approved",
      payment_status: "unpaid",
    },
  ],
  ingredients: [
    {
      id: "i1",
      org_id: "org1",
      name: "Gram flour",
      category: "Dry goods",
      unit: "kg",
      available_qty: 1,
      min_stock_level: 2,
      estimated_unit_price: 80,
      supplier: "Metro",
      updated_at: "2026-12-09T00:00:00Z",
      created_at: "2026-12-01T00:00:00Z",
    },
  ],
  tasks: [],
  checklists: [],
  settlements: [],
  usersById: new Map([["u1", sampleUser]]),
};

describe("reports builder & multi-format exporters", () => {
  it("builds all report categories and filters by department", () => {
    expect(buildReportData(dataset, { report: "events" }).rows).toHaveLength(1);
    expect(buildReportData(dataset, { report: "participants", dept: "Engineering" }).rows).toHaveLength(1);
    expect(buildReportData(dataset, { report: "participants", dept: "Sales" }).rows).toHaveLength(0);
    expect(buildReportData(dataset, { report: "attendance" }).rows[0]).toContain("checked_in");
    expect(buildReportData(dataset, { report: "payments" }).rows).toHaveLength(1);
    expect(buildReportData(dataset, { report: "inventory" }).rows[0]).toContain("YES");
    const settlement = buildReportData(dataset, { report: "settlement" });
    expect(settlement.rows[0]).toContain(30); // Net collection
    expect(settlement.rows[0]).toContain(20); // Unpaid approved expense obligation
  });

  it("escapes CSV formula injection, produces Excel XML, and generates valid PDF 1.4", () => {
    const expReport = buildReportData(dataset, { report: "expenses" });
    const csv = toCsv(expReport);
    expect(csv).toContain("'=SUM(1,2) Onions");

    const xls = toExcelXml(expReport);
    expect(xls).toContain("<table>");
    expect(xls).toContain("Onions");

    const pdf = Buffer.from(toSimplePdf(expReport, "Acme Office")).toString("utf8");
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
  });
});
