import type { Metadata } from "next";
import Link from "next/link";
import { requireManager } from "@/lib/auth";
import { getEvent, getEventSummary } from "@/features/events/queries";
import { listPurchaseItems, listRecipes } from "@/lib/db/queries";
import { applyRecipeToEventAction } from "@/features/preparation/actions";
import { EmptyState, Flash, Stat } from "@/components/shared/common";
import { SubmitButton } from "@/components/shared/submit-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = { title: "Food planning" };

export default async function FoodPlanningPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; applied?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { active } = await requireManager();
  const e = await getEvent(id);
  const [{ summary }, recipes, purchaseItems] = await Promise.all([
    getEventSummary(e),
    listRecipes(active.org_id),
    listPurchaseItems(id),
  ]);
  const plan = e.food_plan ?? [];
  const defaultServings = Math.max(1, summary.portions || e.expected_participants || summary.joined || 20);

  return (
    <div className="flex flex-col gap-5">
      <Flash error={sp.error} message={sp.applied ? "Recipe scaled and added to purchasing plan." : undefined} />

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Meal categories" value={plan.length} />
        <Stat label="Joined participants" value={summary.joined} />
        <Stat label="Confirmed portions" value={summary.portions} tone="success" />
        <Stat label="Scaled ingredients" value={purchaseItems.length} />
      </section>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Scale a reusable recipe</CardTitle>
          <Link href="/inventory" className="text-xs font-semibold text-primary hover:underline">Manage recipes & stock</Link>
        </CardHeader>
        <CardContent>
          {recipes.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No recipe templates yet. <Link href="/inventory" className="font-semibold text-primary">Create a recipe</Link> to auto-scale ingredients by participant count.
            </p>
          ) : (
            <form action={applyRecipeToEventAction} className="grid gap-3 sm:grid-cols-[1fr_160px_auto] sm:items-end">
              <input type="hidden" name="event_id" value={id} />
              <label className="text-xs font-semibold text-muted-foreground">
                Recipe template
                <Select name="recipe_id" className="mt-1">
                  {recipes.map((r) => (
                    <option key={r.id} value={r.id}>{r.name} (base {r.servings} servings)</option>
                  ))}
                </Select>
              </label>
              <label className="text-xs font-semibold text-muted-foreground">
                Target servings
                <Input name="target_servings" type="number" min="1" defaultValue={defaultServings} className="mt-1" />
              </label>
              <SubmitButton>Scale & add to purchasing</SubmitButton>
            </form>
          )}
        </CardContent>
      </Card>

      {purchaseItems.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Calculated vs. approved ingredient quantities</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border text-sm">
              {purchaseItems.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <p className="font-semibold">{item.ingredient_name}</p>
                    <p className="text-xs text-muted-foreground">
                      Calculated: {item.calculated_qty} {item.unit} · Approved: <strong>{item.approved_qty} {item.unit}</strong> · In stock: {item.available_qty} {item.unit}
                    </p>
                  </div>
                  <Badge tone={item.shortage_qty > 0 ? "warning" : "success"}>
                    {item.shortage_qty > 0 ? `Shortage: ${item.shortage_qty} ${item.unit}` : "In stock"}
                  </Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {plan.length === 0 ? (
        <EmptyState
          title="No meal categories planned yet"
          body="Use the Event Wizard (Edit event → Food Planning) to add Breakfast, Lunch, Dinner, Snacks, Beverages, or custom categories."
          href={`/events/${id}/edit`}
          cta="Edit food plan"
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {plan.map((cat) => (
            <Card key={cat.id}>
              <CardHeader>
                <CardTitle>{cat.name}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="divide-y divide-border text-sm">
                  {cat.items.map((item, idx) => (
                    <li key={idx} className="flex items-center justify-between gap-2 py-2">
                      <div>
                        <span className="font-semibold">{item.name}</span>
                        {item.dietary_category ? <span className="ml-2 text-xs text-muted-foreground capitalize">({item.dietary_category})</span> : null}
                      </div>
                      <span className="text-muted-foreground">{item.quantity || "—"}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <div>
        <Link href={`/events/${id}/edit`} className={buttonVariants({ variant: "outline" })}>
          Update food plan in wizard
        </Link>
      </div>
    </div>
  );
}
