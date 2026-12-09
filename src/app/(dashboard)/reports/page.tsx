import type { Metadata } from "next";
import Link from "next/link";
import { Download, FileSpreadsheet, FileText } from "lucide-react";
import { requireManager } from "@/lib/auth";
import { loadOrgReportDataset } from "@/lib/reports/loader";
import { buildReportData, REPORT_CATEGORIES, type ReportCategoryKey } from "@/lib/reports/export";
import { PageHeader, EmptyState, Stat } from "@/components/shared/common";
import { BarCard, LineCard } from "@/components/shared/charts";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { computeEventSettlement, summarizeExpenseBudget } from "@/lib/stats";
import { formatMoney } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";

export const metadata: Metadata = { title: "Reports and analytics" };

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{
    report?: string;
    from?: string;
    to?: string;
    event?: string;
    dept?: string;
    status?: string;
    category?: string;
    method?: string;
  }>;
}) {
  const sp = await searchParams;
  const { active } = await requireManager();
  const dataset = await loadOrgReportDataset(active.org_id);

  const reportKey = (REPORT_CATEGORIES.some((c) => c.key === sp.report) ? sp.report : "events") as ReportCategoryKey;
  const filters = {
    report: reportKey,
    from: sp.from ?? "",
    to: sp.to ?? "",
    eventId: sp.event ?? "all",
    dept: sp.dept ?? "all",
    status: sp.status ?? "all",
    category: sp.category ?? "all",
    method: sp.method ?? "all",
  };

  const report = buildReportData(dataset, filters);

  // Real-data analytics derived strictly from Firestore records
  const liveEvents = dataset.events.filter((e) => e.status !== "draft" && e.status !== "cancelled");
  const totalEstBudget = liveEvents.reduce((s, e) => s + Number(e.estimated_budget ?? 0), 0);
  const budgetSummary = summarizeExpenseBudget(totalEstBudget, dataset.expenses);
  const overallSettlement = computeEventSettlement(dataset.payments, dataset.refunds, dataset.expenses);

  const expByCat = new Map<string, number>();
  for (const x of dataset.expenses) {
    expByCat.set(x.category, (expByCat.get(x.category) ?? 0) + Number(x.amount));
  }
  const catChartData = [...expByCat.entries()].map(([name, v]) => ({ name, value: Math.round(v) }));

  const chronEvents = [...liveEvents].reverse().slice(-8);
  const participationData = chronEvents.map((e) => ({
    name: `${e.dish_name.slice(0, 10)} ${e.event_date.slice(5)}`,
    value: (dataset.participantsByEvent.get(e.id) ?? []).filter((p) => p.status === "joined").length,
  }));
  const collectionData = chronEvents.map((e) => ({
    name: `${e.dish_name.slice(0, 10)} ${e.event_date.slice(5)}`,
    value: Math.round(
      dataset.payments
        .filter((p) => p.event_id === e.id && p.status === "paid")
        .reduce((s, p) => s + Number(p.amount), 0),
    ),
  }));

  const departments = [
    ...new Set(
      [...dataset.usersById.values()]
        .map((u) => u.department)
        .filter((d): d is string => Boolean(d)),
    ),
  ].sort();

  const buildQuery = (over: Record<string, string> = {}) => {
    const p = new URLSearchParams();
    const merged: Record<string, string> = {
      report: reportKey,
      from: filters.from,
      to: filters.to,
      event: filters.eventId,
      dept: filters.dept,
      status: filters.status,
      category: filters.category,
      method: filters.method,
      ...over,
    };
    for (const [k, v] of Object.entries(merged)) {
      if (v && v !== "all") p.set(k, v);
    }
    return p.toString();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & analytics"
        description={`${active.organizations.name} — real-time operational and financial reporting.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <a href={`/api/reports/export?${buildQuery({ format: "csv" })}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              <Download className="size-4" /> CSV
            </a>
            <a href={`/api/reports/export?${buildQuery({ format: "excel" })}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              <FileSpreadsheet className="size-4" /> Excel
            </a>
            <a href={`/api/reports/export?${buildQuery({ format: "pdf" })}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              <FileText className="size-4" /> PDF
            </a>
          </div>
        }
      />

      <section aria-label="Financial overview" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Verified collection" value={formatMoney(overallSettlement.metrics.verifiedPayments)} tone="success" />
        <Stat label="Completed refunds" value={formatMoney(overallSettlement.metrics.completedRefunds)} />
        <Stat label="Net collection" value={formatMoney(overallSettlement.metrics.netCollection)} tone="success" />
        <Stat label="Approved expenses" value={formatMoney(overallSettlement.metrics.approvedExpenses)} hint={`${budgetSummary.budgetUtilizationPct}% budget utilized`} />
      </section>

      <div role="tablist" aria-label="Report categories" className="-mx-4 overflow-x-auto px-4">
        <div className="flex w-max gap-1 rounded-xl bg-muted p-1 text-xs font-semibold">
          {REPORT_CATEGORIES.map((c) => (
            <Link
              key={c.key}
              href={`/reports?${buildQuery({ report: c.key })}`}
              role="tab"
              aria-selected={reportKey === c.key}
              className={cn(
                "rounded-lg px-3 py-1.5 whitespace-nowrap",
                reportKey === c.key ? "bg-surface text-foreground shadow-card" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {c.label}
            </Link>
          ))}
        </div>
      </div>

      <form method="get" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" role="search" aria-label="Report filters">
        <input type="hidden" name="report" value={reportKey} />
        <Select name="event" defaultValue={filters.eventId} aria-label="Event">
          <option value="all">All events</option>
          {dataset.events.map((ev) => (
            <option key={ev.id} value={ev.id}>{ev.dish_name} ({ev.event_date})</option>
          ))}
        </Select>
        <Select name="dept" defaultValue={filters.dept} aria-label="Department">
          <option value="all">All departments</option>
          {departments.map((d) => <option key={d} value={d}>{d}</option>)}
        </Select>
        <Input name="from" type="date" defaultValue={filters.from} aria-label="From date" />
        <Input name="to" type="date" defaultValue={filters.to} aria-label="To date" />
        <Input name="status" defaultValue={filters.status === "all" ? "" : filters.status} placeholder="Status (optional)" aria-label="Status" />
        <Input name="category" defaultValue={filters.category === "all" ? "" : filters.category} placeholder="Category (optional)" aria-label="Category" />
        <Select name="method" defaultValue={filters.method} aria-label="Payment method">
          <option value="all">Any payment method</option>
          <option value="manual">Manual UPI</option>
          <option value="automated">Automated</option>
          <option value="upi">Expense: UPI</option>
          <option value="cash">Expense: Cash</option>
        </Select>
        <Button type="submit" variant="outline">Apply filters</Button>
      </form>

      <section aria-label="Report data">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-lg font-bold">{report.title}</h2>
          <span className="text-xs text-muted-foreground">{report.rows.length} row(s)</span>
        </div>
        {report.rows.length === 0 ? (
          <EmptyState title="No matching records" body="Adjust your report filters or select another category." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {report.headers.map((h) => (
                  <TableHead key={h}>{h}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.rows.slice(0, 100).map((row, rIdx) => (
                <TableRow key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <TableCell key={cIdx} className="whitespace-nowrap">{String(cell ?? "")}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <section aria-label="Analytics charts" className="grid gap-4 md:grid-cols-2">
        <BarCard title="Collection trends by event" prefix="₹" data={collectionData} empty="No confirmed collections yet" />
        <BarCard title="Expenses by category" prefix="₹" data={catChartData} empty="No expenses recorded yet" />
        <LineCard title="Participation trend" data={participationData} />
      </section>
    </div>
  );
}
