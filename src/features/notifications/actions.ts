"use server";

import { revalidatePath } from "next/cache";
import { requireContext } from "@/lib/auth";
import { C, db, listWhere, nowIso } from "@/lib/db/core";

export async function markNotificationReadAction(formData: FormData) {
  const { user } = await requireContext();
  const ref = db().collection(C.notifications).doc(String(formData.get("id")));
  const snap = await ref.get();
  if (snap.exists && snap.data()?.user_id === user.id) await ref.update({ read_at: nowIso() });
  revalidatePath("/", "layout");
}

export async function markAllReadAction() {
  const { user } = await requireContext();
  const list = await listWhere<{ read_at: string | null }>(C.notifications, ["user_id", user.id]);
  const batch = db().batch();
  for (const n of list.filter((x) => !x.read_at)) batch.update(db().collection(C.notifications).doc(n.id), { read_at: nowIso() });
  await batch.commit();
  revalidatePath("/", "layout");
}
