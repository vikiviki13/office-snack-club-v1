"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireContext } from "@/lib/auth";
import { C, db } from "@/lib/db/core";
import { ORG_COOKIE, SESSION_COOKIE } from "@/lib/env";
import { profileSchema } from "@/lib/validations";
import type { ActionState } from "@/types";

export async function logoutAction() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.delete(ORG_COOKIE);
  redirect("/login");
}

export async function updateProfileAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireContext();
  const parsed = profileSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const fe: Record<string, string> = {};
    for (const i of parsed.error.issues) fe[String(i.path[0])] ??= i.message;
    return { fieldErrors: fe };
  }
  await db().collection(C.users).doc(user.id).update({
    full_name: parsed.data.full_name,
    phone: parsed.data.phone ?? null,
    employee_id: parsed.data.employee_id ?? null,
    department: parsed.data.department ?? null,
  });
  revalidatePath("/", "layout");
  return { ok: true, message: "Profile saved." };
}
