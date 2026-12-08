import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { sendDeadlineReminders } from "@/lib/db/ops";

export const runtime = "nodejs";

// Vercel Cron calls this with "Authorization: Bearer $CRON_SECRET"
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  const given = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const ok = secret.length >= 16 && given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  if (!ok) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ notified: await sendDeadlineReminders() });
  } catch {
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
