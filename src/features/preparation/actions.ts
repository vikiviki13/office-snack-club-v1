"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireManager } from "@/lib/auth";
import { friendlyError } from "@/lib/errors";
import { ingredientSchema, prepChecklistSchema, purchaseUpdateSchema, recipeSchema } from "@/lib/validations";
import {
  addChecklistItem,
  applyRecipeToEvent,
  createRecipe,
  deleteRecipe,
  seedDefaultChecklists,
  toggleChecklistItem,
  updatePrepTaskStatus,
  updatePurchaseItem,
  upsertIngredient,
} from "@/lib/db/ops";
import type { PrepTaskPriority, PrepTaskStatus } from "@/types";

export async function upsertIngredientAction(formData: FormData): Promise<void> {
  const { user, active } = await requireManager();
  const parsed = ingredientSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    redirect(`/inventory?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  }
  try {
    await upsertIngredient(user.id, active.org_id, parsed.data);
  } catch (e) {
    redirect(`/inventory?error=${encodeURIComponent(friendlyError(e))}`);
  }
  revalidatePath("/inventory");
  redirect("/inventory?saved=1");
}

export async function createRecipeAction(formData: FormData): Promise<void> {
  const { user, active } = await requireManager();
  const ingName = String(formData.get("ing_name") ?? "").trim();
  const ingQty = Number(formData.get("ing_qty") ?? 0);
  const ingUnit = String(formData.get("ing_unit") ?? "g");
  let ingredients: unknown[] = [];
  const jsonRaw = formData.get("ingredients_json");
  if (typeof jsonRaw === "string" && jsonRaw.trim()) {
    try {
      ingredients = JSON.parse(jsonRaw);
    } catch {
      ingredients = [];
    }
  } else if (ingName && ingQty > 0) {
    ingredients = [{ name: ingName, quantity: ingQty, unit: ingUnit }];
  }

  const parsed = recipeSchema.safeParse({
    name: formData.get("name"),
    category: formData.get("category") || "snacks",
    servings: formData.get("servings"),
    prep_time_minutes: formData.get("prep_time_minutes") || 30,
    instructions: formData.get("instructions") || undefined,
    ingredients,
  });
  if (!parsed.success) {
    redirect(`/inventory?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  }
  try {
    await createRecipe(user.id, active.org_id, parsed.data);
  } catch (e) {
    redirect(`/inventory?error=${encodeURIComponent(friendlyError(e))}`);
  }
  revalidatePath("/inventory");
  redirect("/inventory?saved=1");
}

export async function deleteRecipeAction(formData: FormData): Promise<void> {
  const { user, active } = await requireManager();
  await deleteRecipe(user.id, active.org_id, String(formData.get("recipe_id")));
  revalidatePath("/inventory");
}

export async function applyRecipeToEventAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id"));
  const recipeId = String(formData.get("recipe_id"));
  const servings = Math.max(1, Number(formData.get("target_servings") ?? 1));
  let error: string | undefined;
  try {
    await applyRecipeToEvent(user.id, eventId, recipeId, servings);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  redirect(`/events/${eventId}/food-planning${error ? `?error=${encodeURIComponent(error)}` : "?applied=1"}`);
}

export async function updatePurchaseItemAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id"));
  const parsed = purchaseUpdateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    redirect(`/events/${eventId}/preparation?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  }
  let error: string | undefined;
  try {
    await updatePurchaseItem(user.id, eventId, parsed.data.item_id, parsed.data);
  } catch (e) {
    error = friendlyError(e);
  }
  revalidatePath("/", "layout");
  if (error) redirect(`/events/${eventId}/preparation?error=${encodeURIComponent(error)}`);
}

export async function updatePrepTaskStatusAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id"));
  const taskId = String(formData.get("task_id"));
  const status = String(formData.get("status")) as PrepTaskStatus;
  const assignedTo = formData.has("assigned_to") ? String(formData.get("assigned_to")) || null : undefined;
  const dueDate = formData.has("due_date") ? String(formData.get("due_date")) || null : undefined;
  const priority = formData.has("priority") ? (String(formData.get("priority")) as PrepTaskPriority) : undefined;
  await updatePrepTaskStatus(user.id, eventId, taskId, status, { assigned_to: assignedTo, due_date: dueDate, priority });
  revalidatePath("/", "layout");
}

export async function seedChecklistsAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id"));
  await seedDefaultChecklists(user.id, eventId);
  revalidatePath("/", "layout");
}

export async function addChecklistItemAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  const eventId = String(formData.get("event_id"));
  const parsed = prepChecklistSchema.safeParse({
    event_id: eventId,
    category: formData.get("category"),
    title: formData.get("title"),
    mandatory: formData.get("mandatory") === "on" || formData.get("mandatory") === "true",
  });
  if (!parsed.success) {
    redirect(`/events/${eventId}/preparation?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  }
  await addChecklistItem(user.id, eventId, parsed.data.category, parsed.data.title, parsed.data.mandatory);
  revalidatePath("/", "layout");
}

export async function toggleChecklistItemAction(formData: FormData): Promise<void> {
  const { user } = await requireManager();
  await toggleChecklistItem(user.id, String(formData.get("item_id")), formData.get("done") === "true");
  revalidatePath("/", "layout");
}
