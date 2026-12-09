import { NextResponse } from "next/server";
import { hasFirebaseEnv } from "@/lib/env";

export const runtime = "nodejs";

/** Lightweight liveness check for uptime monitors; never exposes secrets or stack traces. */
export async function GET() {
  return NextResponse.json(
    {
      status: "ok",
      firebaseConfigured: hasFirebaseEnv(),
      timestamp: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
