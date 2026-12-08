import { NextResponse } from "next/server";
import { getContext } from "@/lib/auth";
import { getEventFor, listParticipantRows } from "@/lib/db/queries";
import { getRole, isSuperAdmin } from "@/lib/db/ops";
import { csvEscape } from "@/lib/utils/format";

// Participant export for organizers only
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getContext();
  if (!ctx) return new NextResponse("Unauthorized", { status: 401 });
  const ev = await getEventFor(ctx.user.id, id);
  if (!ev) return new NextResponse("Not found", { status: 404 });
  const role = await getRole(ev.org_id, ctx.user.id);
  if (role !== "admin" && role !== "organizer" && !(await isSuperAdmin(ctx.user.id))) return new NextResponse("Forbidden", { status: 403 });

  const rows = await listParticipantRows(id);
  const header = ["Name", "Email", "Mobile", "Participation", "Joined at", "Payment status", "Amount", "Payment reference", "UPI transaction ref"];
  const lines = [header.join(",")];
  for (const r of rows) {
    lines.push([r.profiles?.full_name, r.profiles?.email, r.profiles?.phone, r.status, r.joined_at, r.payment?.status, r.payment?.amount, r.payment?.reference, r.payment?.upi_txn_ref].map(csvEscape).join(","));
  }
  return new NextResponse(lines.join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${ev.code}-participants.csv"`, "Cache-Control": "no-store" },
  });
}
