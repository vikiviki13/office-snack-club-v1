import type { Metadata } from "next";
import { Trash2 } from "lucide-react";
import { requireManager } from "@/lib/auth";
import { listIngredients, listRecipes } from "@/lib/db/queries";
import { createRecipeAction, deleteRecipeAction, upsertIngredientAction } from "@/features/preparation/actions";
import { UNITS } from "@/lib/food/units";
import { EmptyState, Flash, PageHeader } from "@/components/shared/common";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/shared/submit-button";

export const metadata: Metadata = { title: "Inventory & Recipes" };

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const sp = await searchParams;
  const { active } = await requireManager();
  const [ingredients, recipes] = await Promise.all([listIngredients(active.org_id), listRecipes(active.org_id)]);

  return (
    <>
      <PageHeader
        title="Inventory & Recipe Templates"
        description="Manage ingredient stock levels, unit pricing, suppliers, and reusable scaled recipes."
      />
      <Flash error={sp.error} message={sp.saved ? "Saved successfully." : undefined} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Add or update ingredient</CardTitle>
          </CardHeader>
          <CardContent>
            <form action={upsertIngredientAction} className="grid gap-3 sm:grid-cols-2">
              <Input name="name" required placeholder="Ingredient name (e.g. Gram flour)" />
              <Input name="category" required defaultValue="Dry goods" placeholder="Category" />
              <Select name="unit" defaultValue="kg" aria-label="Unit">
                {UNITS.map((u) => (
                  <option key={u.value} value={u.value}>{u.label}</option>
                ))}
              </Select>
              <Input name="available_qty" type="number" step="0.01" min="0" required placeholder="Available qty" />
              <Input name="min_stock_level" type="number" step="0.01" min="0" defaultValue="0" placeholder="Min stock level" />
              <Input name="estimated_unit_price" type="number" step="0.01" min="0" defaultValue="0" placeholder="Est. unit price" />
              <Input name="supplier" placeholder="Supplier (optional)" className="sm:col-span-2" />
              <div className="sm:col-span-2">
                <SubmitButton>Save ingredient</SubmitButton>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Create reusable recipe</CardTitle>
          </CardHeader>
          <CardContent>
            <form action={createRecipeAction} className="grid gap-3 sm:grid-cols-2">
              <Input name="name" required placeholder="Recipe name (e.g. Onion Bajji)" />
              <Input name="category" required defaultValue="snacks" placeholder="Category" />
              <Input name="servings" type="number" min="1" required defaultValue="10" placeholder="Base servings" />
              <Input name="prep_time_minutes" type="number" min="1" defaultValue="30" placeholder="Prep time (mins)" />
              <div className="grid gap-2 sm:col-span-2 sm:grid-cols-[1fr_100px_110px]">
                <Input name="ing_name" required placeholder="Primary ingredient" />
                <Input name="ing_qty" type="number" step="0.01" min="0.01" required placeholder="Qty" />
                <Select name="ing_unit" defaultValue="kg" aria-label="Ingredient unit">
                  {UNITS.map((u) => (
                    <option key={u.value} value={u.value}>{u.value}</option>
                  ))}
                </Select>
              </div>
              <Textarea name="instructions" rows={2} placeholder="Preparation instructions..." className="sm:col-span-2" />
              <div className="sm:col-span-2">
                <SubmitButton>Save recipe template</SubmitButton>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Ingredient inventory ({ingredients.length})</CardTitle>
          </CardHeader>
          <CardContent>
            {ingredients.length === 0 ? (
              <EmptyState title="No ingredients recorded" body="Add ingredients above to track stock levels and shortages." />
            ) : (
              <ul className="divide-y divide-border text-sm">
                {ingredients.map((ing) => {
                  const low = ing.available_qty <= ing.min_stock_level;
                  return (
                    <li key={ing.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div>
                        <p className="font-semibold">{ing.name} <span className="text-xs text-muted-foreground">· {ing.category}</span></p>
                        <p className="text-xs text-muted-foreground">
                          Est. {ing.estimated_unit_price}/{ing.unit}{ing.supplier ? ` · ${ing.supplier}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={low ? "danger" : "success"}>
                          {ing.available_qty} {ing.unit}
                        </Badge>
                        {low ? <Badge tone="warning">Low stock</Badge> : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recipe templates ({recipes.length})</CardTitle>
          </CardHeader>
          <CardContent>
            {recipes.length === 0 ? (
              <EmptyState title="No recipes yet" body="Create a reusable recipe above, then apply it to any event to auto-scale ingredients." />
            ) : (
              <ul className="divide-y divide-border text-sm">
                {recipes.map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-3 py-3">
                    <div>
                      <p className="font-bold">{r.name} <span className="text-xs font-normal text-muted-foreground">({r.servings} servings · {r.prep_time_minutes} min)</span></p>
                      <p className="text-xs text-muted-foreground">
                        {r.ingredients.map((i) => `${i.name}: ${i.quantity} ${i.unit}`).join(", ")}
                      </p>
                    </div>
                    <form action={deleteRecipeAction}>
                      <input type="hidden" name="recipe_id" value={r.id} />
                      <Button type="submit" size="icon" variant="ghost" aria-label={`Delete ${r.name}`}><Trash2 className="size-4" /></Button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
