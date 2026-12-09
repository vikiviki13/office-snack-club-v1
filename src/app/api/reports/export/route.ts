import { NextResponse } from "next/server";
import { getContext } from "@/lib/auth";
import { isManager } from "@/lib/permissions";
import { loadOrgReportDataset } from "@/lib/reports/loader";
import { buildReportData, toCsv, toExcelXml, toSimplePdf, type ReportCategoryKey } from "@/lib/reports/export";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const ctx = await getContext();
  if (!ctx || !ctx.active) return new NextResponse("Unauthorized", { status: 401 });
  if (!isManager(ctx.active.role, ctx.profile.is_super_admin)) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  const url = new URL(req.url);
  const sp = url.searchParams;
  const reportKey = (sp.get("report") ?? "events") as ReportCategoryKey;
  const format = sp.get("format") ?? "csv";

  const dataset = await loadOrgReportDataset(ctx.active.org_id);
  const report = buildReportData(dataset, {
    report: reportKey,
    from: sp.get("from") ?? undefined,
    to: sp.get("to") ?? undefined,
    eventId: sp.get("event") ?? undefined,
    dept: sp.get("dept") ?? undefined,
    status: sp.get("status") ?? undefined,
    category: sp.get("category") ?? undefined,
    method: sp.get("method") ?? undefined,
  });

  const slug = `osc-${reportKey}-report`;
  if (format === "excel" || format === "xls") {
    return new NextResponse(toExcelXml(report), {
      headers: {
        "Content-Type": "application/vnd.ms-excel; charset=utf-8",
        "Content-Disposition": `attachment; filename="${slug}.xls"`,
        "Cache-Control": "no-store",
      },
    });
  }
  if (format === "pdf") {
    const pdfBytes = toSimplePdf(report, ctx.active.organizations.name);
    return new NextResponse(Buffer.from(pdfBytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${slug}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  }

  return new NextResponse(toCsv(report), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${slug}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
