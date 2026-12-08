"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { clientDb } from "@/lib/firebase/client";

/**
 * Re-renders server components when matching Firestore documents change (live updates).
 * Firestore rules decide what the signed-in user may listen to; if a listener is denied or offline, pages still work on normal navigation.
 */
export function RealtimeRefresh({ collection: col, where: conds }: { collection: string; where: [string, string][] }) {
  const router = useRouter();
  const key = JSON.stringify(conds);
  useEffect(() => {
    let first = true;
    const q = query(collection(clientDb(), col), ...(JSON.parse(key) as [string, string][]).map(([f, v]) => where(f, "==", v)));
    const unsub = onSnapshot(q, () => { if (first) { first = false; return; } router.refresh(); }, () => undefined);
    return () => unsub();
  }, [col, key, router]);
  return null;
}
