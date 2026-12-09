"use client";

import { useState, useTransition } from "react";
import { Check, ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Flash } from "@/components/shared/common";
import { saveEventWizardAction, deleteTemplateAction } from "./actions";
import type {
  BudgetCategory,
  EventCategory,
  EventTemplate,
  FoodPlanCategory,
  ParticipationScope,
  SnackEvent,
} from "@/types";
import { isoToZonedInput } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";

const STEPS = [
  "Basic Info",
  "Participation",
  "Food Planning",
  "Budget",
  "Payment",
  "Review & Publish",
];

const DEFAULT_MEAL_CATEGORIES = ["Snacks", "Beverages", "Breakfast", "Lunch", "Dinner"];

export interface WizardInitial {
  eventId?: string;
  title: string;
  dish_name: string;
  dish_description: string;
  description: string;
  category: EventCategory;
  event_date: string;
  collection_deadline: string;
  serving_time: string;
  end_time: string;
  location: string;
  organizer_id: string;
  visibility: "organization" | "invite_link";
  participation_scope: ParticipationScope;
  target_departments: string;
  target_groups: string;
  max_participants: string;
  waitlist_enabled: boolean;
  registration_requirements: string;
  food_plan: FoodPlanCategory[];
  estimated_budget: string;
  expected_participants: string;
  budget_categories: BudgetCategory[];
  requires_approval: boolean;
  is_free: boolean;
  contribution_amount: string;
  currency: "INR" | "USD" | "EUR" | "GBP" | "AED";
  payment_method: "manual" | "automated";
  payment_instructions: string;
  upi_id_override: string;
  proof_required: boolean;
}

export function buildWizardInitial(userId: string, tz: string, e?: SnackEvent): WizardInitial {
  if (e) {
    return {
      eventId: e.id,
      title: e.title,
      dish_name: e.dish_name,
      dish_description: e.dish_description ?? "",
      description: e.description ?? "",
      category: e.category ?? "snacks",
      event_date: e.event_date,
      collection_deadline: isoToZonedInput(e.collection_deadline, tz),
      serving_time: isoToZonedInput(e.serving_time, tz),
      end_time: e.end_time ? isoToZonedInput(e.end_time, tz) : "",
      location: e.location,
      organizer_id: e.organizer_id ?? userId,
      visibility: e.visibility,
      participation_scope: e.participation_scope ?? "organization",
      target_departments: (e.target_departments ?? []).join(", "),
      target_groups: (e.target_groups ?? []).join(", "),
      max_participants: e.max_participants ? String(e.max_participants) : "",
      waitlist_enabled: Boolean(e.waitlist_enabled),
      registration_requirements: e.registration_requirements ?? e.special_instructions ?? "",
      food_plan: e.food_plan ?? [],
      estimated_budget: e.estimated_budget != null ? String(e.estimated_budget) : "",
      expected_participants: e.expected_participants != null ? String(e.expected_participants) : "",
      budget_categories: e.budget_categories ?? [],
      requires_approval: Boolean(e.requires_approval),
      is_free: Boolean(e.is_free || Number(e.contribution_amount) === 0),
      contribution_amount: String(e.contribution_amount ?? 30),
      currency: (e.currency as WizardInitial["currency"]) ?? "INR",
      payment_method: e.payment_method,
      payment_instructions: e.payment_instructions ?? "",
      upi_id_override: e.upi_id_override ?? "",
      proof_required: Boolean(e.proof_required),
    };
  }
  const day = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  return {
    title: "",
    dish_name: "",
    dish_description: "",
    description: "",
    category: "snacks",
    event_date: day,
    collection_deadline: `${day}T16:00`,
    serving_time: `${day}T16:45`,
    end_time: `${day}T17:30`,
    location: "Office Cafeteria",
    organizer_id: userId,
    visibility: "organization",
    participation_scope: "organization",
    target_departments: "",
    target_groups: "",
    max_participants: "",
    waitlist_enabled: false,
    registration_requirements: "",
    food_plan: [{ id: "snacks", name: "Snacks", items: [{ name: "", quantity: "" }] }],
    estimated_budget: "",
    expected_participants: "20",
    budget_categories: [{ category: "Ingredients", estimated_amount: 0 }],
    requires_approval: false,
    is_free: false,
    contribution_amount: "30",
    currency: "INR",
    payment_method: "manual",
    payment_instructions: "",
    upi_id_override: "",
    proof_required: false,
  };
}

export function EventWizard({
  initial,
  organizers,
  templates = [],
  orgUpiId,
}: {
  initial: WizardInitial;
  organizers: { id: string; name: string }[];
  templates?: EventTemplate[];
  orgUpiId?: string | null;
}) {
  const [step, setStep] = useState(0);
  const [data, setData] = useState<WizardInitial>(initial);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string>();
  const [pending, start] = useTransition();

  const update = <K extends keyof WizardInitial>(key: K, value: WizardInitial[K]) => {
    setData((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  };

  const applyTemplate = (t: EventTemplate) => {
    setData((prev) => ({
      ...prev,
      title: t.name,
      dish_name: t.dish_name,
      dish_description: t.dish_description ?? "",
      description: t.description ?? "",
      category: t.category,
      location: t.location,
      is_free: t.is_free,
      contribution_amount: String(t.contribution_amount),
      currency: (t.currency as WizardInitial["currency"]) ?? "INR",
      participation_scope: t.participation_scope,
      waitlist_enabled: t.waitlist_enabled,
      food_plan: t.food_plan.length ? t.food_plan : prev.food_plan,
      estimated_budget: t.estimated_budget != null ? String(t.estimated_budget) : "",
      requires_approval: t.requires_approval,
    }));
  };

  const validateStep = (s: number): boolean => {
    const e: Record<string, string> = {};
    if (s === 0) {
      if (data.title.trim().length < 3) e.title = "Give the event a title (at least 3 characters)";
      if (data.dish_name.trim().length < 2) e.dish_name = "Name the main dish";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data.event_date)) e.event_date = "Pick the event date";
      if (!data.serving_time) e.serving_time = "Pick the start time";
      if (data.end_time && data.end_time < data.serving_time) e.end_time = "End time must be after start time";
      if (data.location.trim().length < 2) e.location = "Enter the venue";
      if (!data.organizer_id) e.organizer_id = "Select an organizer";
    } else if (s === 1) {
      if (!data.collection_deadline) e.collection_deadline = "Pick the registration deadline";
      else if (data.serving_time && data.collection_deadline > data.serving_time) {
        e.collection_deadline = "Registration deadline must be before start time";
      }
      if (data.max_participants && (Number(data.max_participants) < 1 || !Number.isInteger(Number(data.max_participants)))) {
        e.max_participants = "Enter a valid whole number";
      }
    } else if (s === 3) {
      if (data.estimated_budget && Number(data.estimated_budget) < 0) e.estimated_budget = "Budget cannot be negative";
      if (data.expected_participants && Number(data.expected_participants) < 1) e.expected_participants = "Must be at least 1";
    } else if (s === 4) {
      if (!data.is_free) {
        const amt = Number(data.contribution_amount);
        if (!Number.isFinite(amt) || amt < 1 || amt > 10000) e.contribution_amount = "Enter a contribution between 1 and 10,000";
      }
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const nextStep = () => {
    if (validateStep(step)) setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const submitWizard = (intent: "draft" | "submit_approval" | "publish") => {
    setServerError(undefined);
    for (let i = 0; i < 5; i++) {
      if (!validateStep(i)) {
        setStep(i);
        return;
      }
    }

    const fd = new FormData();
    if (data.eventId) fd.set("id", data.eventId);
    fd.set("intent", intent);
    fd.set("title", data.title);
    fd.set("dish_name", data.dish_name);
    fd.set("dish_description", data.dish_description);
    fd.set("description", data.description);
    fd.set("category", data.category);
    fd.set("event_date", data.event_date);
    fd.set("collection_deadline", data.collection_deadline);
    fd.set("serving_time", data.serving_time);
    fd.set("end_time", data.end_time);
    fd.set("location", data.location);
    fd.set("organizer_id", data.organizer_id);
    fd.set("visibility", data.visibility);
    fd.set("participation_scope", data.participation_scope);
    fd.set(
      "target_departments",
      JSON.stringify(
        data.target_departments
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
      ),
    );
    fd.set(
      "target_groups",
      JSON.stringify(
        data.target_groups
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
      ),
    );
    fd.set("max_participants", data.max_participants);
    fd.set("waitlist_enabled", String(data.waitlist_enabled));
    fd.set("registration_requirements", data.registration_requirements);
    fd.set("special_instructions", data.registration_requirements);
    fd.set(
      "food_plan",
      JSON.stringify(
        data.food_plan
          .map((cat) => ({ ...cat, items: cat.items.filter((i) => i.name.trim()) }))
          .filter((cat) => cat.name.trim() && cat.items.length > 0),
      ),
    );
    fd.set("estimated_budget", data.estimated_budget);
    fd.set("expected_participants", data.expected_participants);
    fd.set("budget_categories", JSON.stringify(data.budget_categories.filter((b) => b.category.trim())));
    fd.set("requires_approval", String(data.requires_approval));
    fd.set("is_free", String(data.is_free));
    fd.set("contribution_amount", data.is_free ? "0" : data.contribution_amount);
    fd.set("currency", data.currency);
    fd.set("payment_method", data.payment_method);
    fd.set("payment_instructions", data.payment_instructions);
    fd.set("upi_id_override", data.upi_id_override);
    fd.set("proof_required", String(data.proof_required));
    if (photoFile) fd.set("dish_photo", photoFile);

    start(async () => {
      const res = await saveEventWizardAction(fd);
      if (res?.fieldErrors) setErrors(res.fieldErrors);
      if (res?.error) setServerError(res.error);
    });
  };

  const estBudgetNum = Number(data.estimated_budget) || 0;
  const expPartNum = Number(data.expected_participants) || 0;
  const estPerPerson = estBudgetNum > 0 && expPartNum > 0 ? (estBudgetNum / expPartNum).toFixed(2) : "—";

  return (
    <div className="flex flex-col gap-6">
      {!data.eventId && templates.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Start from a template (optional)</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {templates.map((t) => (
              <div key={t.id} className="flex items-center gap-1 rounded-xl border border-border bg-muted/40 px-3 py-1.5 text-sm">
                <button type="button" onClick={() => applyTemplate(t)} className="font-semibold text-primary hover:underline">
                  {t.name}
                </button>
                <form action={deleteTemplateAction}>
                  <input type="hidden" name="template_id" value={t.id} />
                  <button type="submit" aria-label={`Delete template ${t.name}`} className="ml-1 text-muted-foreground hover:text-danger">
                    <Trash2 className="size-3.5" />
                  </button>
                </form>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <ol aria-label="Wizard steps" className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {STEPS.map((label, idx) => {
          const done = idx < step;
          const active = idx === step;
          return (
            <li key={label}>
              <button
                type="button"
                onClick={() => {
                  if (idx < step || validateStep(step)) setStep(idx);
                }}
                className={cn(
                  "flex w-full items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs font-semibold transition-colors",
                  active ? "border-primary bg-primary-soft text-primary" : done ? "border-border bg-surface text-foreground" : "border-border bg-muted/40 text-muted-foreground",
                )}
              >
                <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full text-[11px]", done ? "bg-primary text-primary-foreground" : active ? "bg-primary text-primary-foreground" : "bg-muted")}>
                  {done ? <Check className="size-3" /> : idx + 1}
                </span>
                <span className="truncate">{label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      <Flash error={serverError} />

      <Card>
        <CardContent className="pt-6">
          {step === 0 ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Event name" htmlFor="w_title" error={errors.title} className="sm:col-span-2">
                <Input id="w_title" value={data.title} onChange={(e) => update("title", e.target.value)} placeholder="Friday Evening Snacks" />
              </Field>
              <Field label="Main dish / highlight" htmlFor="w_dish" error={errors.dish_name}>
                <Input id="w_dish" value={data.dish_name} onChange={(e) => update("dish_name", e.target.value)} placeholder="Onion Bajji" />
              </Field>
              <Field label="Event category" htmlFor="w_cat">
                <Select id="w_cat" value={data.category} onChange={(e) => update("category", e.target.value as EventCategory)}>
                  <option value="snacks">Snacks</option>
                  <option value="breakfast">Breakfast</option>
                  <option value="lunch">Lunch</option>
                  <option value="dinner">Dinner</option>
                  <option value="beverages">Beverages</option>
                  <option value="celebration">Team Celebration</option>
                  <option value="other">Other</option>
                </Select>
              </Field>
              <Field label="Event date" htmlFor="w_date" error={errors.event_date}>
                <Input id="w_date" type="date" value={data.event_date} onChange={(e) => update("event_date", e.target.value)} />
              </Field>
              <Field label="Venue" htmlFor="w_loc" error={errors.location}>
                <Input id="w_loc" value={data.location} onChange={(e) => update("location", e.target.value)} placeholder="Office Cafeteria" />
              </Field>
              <Field label="Start time" htmlFor="w_start" error={errors.serving_time}>
                <Input id="w_start" type="datetime-local" value={data.serving_time} onChange={(e) => update("serving_time", e.target.value)} />
              </Field>
              <Field label="End time (optional)" htmlFor="w_end" error={errors.end_time}>
                <Input id="w_end" type="datetime-local" value={data.end_time} onChange={(e) => update("end_time", e.target.value)} />
              </Field>
              <Field label="Event organizer" htmlFor="w_org" error={errors.organizer_id}>
                <Select id="w_org" value={data.organizer_id} onChange={(e) => update("organizer_id", e.target.value)}>
                  {organizers.map((o) => (
                    <option key={o.id} value={o.id}>{o.name}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Cover image (optional)" htmlFor="w_photo" error={errors.dish_photo} hint="JPG, PNG, or WebP up to 4 MB.">
                <Input id="w_photo" type="file" accept="image/jpeg,image/png,image/webp" className="py-2" onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)} />
              </Field>
              <Field label="Event description" htmlFor="w_desc" className="sm:col-span-2">
                <Textarea id="w_desc" rows={3} value={data.description} onChange={(e) => update("description", e.target.value)} placeholder="What's the occasion or menu?" />
              </Field>
            </div>
          ) : null}

          {step === 1 ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Who can access" htmlFor="w_vis">
                <Select id="w_vis" value={data.visibility} onChange={(e) => update("visibility", e.target.value as "organization" | "invite_link")}>
                  <option value="organization">Organization members</option>
                  <option value="invite_link">Anyone with invite link</option>
                </Select>
              </Field>
              <Field label="Participation scope" htmlFor="w_scope">
                <Select id="w_scope" value={data.participation_scope} onChange={(e) => update("participation_scope", e.target.value as ParticipationScope)}>
                  <option value="organization">Organization-wide</option>
                  <option value="department">Department-based</option>
                  <option value="groups">Specific employee groups</option>
                </Select>
              </Field>
              {data.participation_scope === "department" ? (
                <Field label="Target departments (comma-separated)" htmlFor="w_depts" className="sm:col-span-2">
                  <Input id="w_depts" value={data.target_departments} onChange={(e) => update("target_departments", e.target.value)} placeholder="Engineering, Design, Product" />
                </Field>
              ) : null}
              {data.participation_scope === "groups" ? (
                <Field label="Target employee groups (comma-separated)" htmlFor="w_groups" className="sm:col-span-2">
                  <Input id="w_groups" value={data.target_groups} onChange={(e) => update("target_groups", e.target.value)} placeholder="Floor 3, Interns, Night Shift" />
                </Field>
              ) : null}
              <Field label="Registration deadline" htmlFor="w_dl" error={errors.collection_deadline}>
                <Input id="w_dl" type="datetime-local" value={data.collection_deadline} onChange={(e) => update("collection_deadline", e.target.value)} />
              </Field>
              <Field label="Participant capacity (optional)" htmlFor="w_cap" error={errors.max_participants} hint="Leave blank for unlimited.">
                <Input id="w_cap" type="number" min="1" value={data.max_participants} onChange={(e) => update("max_participants", e.target.value)} />
              </Field>
              <label className="flex items-center gap-2 text-sm font-semibold sm:col-span-2">
                <input type="checkbox" checked={data.waitlist_enabled} onChange={(e) => update("waitlist_enabled", e.target.checked)} className="size-4 accent-[rgb(var(--primary))]" />
                Enable waitlist when capacity is full
              </label>
              <Field label="Registration requirements / special notes" htmlFor="w_req" className="sm:col-span-2">
                <Textarea id="w_req" rows={2} value={data.registration_requirements} onChange={(e) => update("registration_requirements", e.target.value)} placeholder="Allergies, bring your own mug, etc." />
              </Field>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">Add meal categories (Breakfast, Lunch, Dinner, Snacks, Beverages, or custom) and items.</p>
                <div className="flex flex-wrap gap-1.5">
                  {DEFAULT_MEAL_CATEGORIES.map((name) => (
                    <Button
                      key={name}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => update("food_plan", [...data.food_plan, { id: `${name.toLowerCase()}-${Date.now()}`, name, items: [{ name: "", quantity: "" }] }])}
                    >
                      <Plus className="size-3.5" /> {name}
                    </Button>
                  ))}
                </div>
              </div>

              {data.food_plan.map((cat, cIdx) => (
                <div key={cat.id} className="rounded-xl border border-border p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <Input
                      value={cat.name}
                      onChange={(e) => {
                        const next = [...data.food_plan];
                        next[cIdx] = { ...cat, name: e.target.value };
                        update("food_plan", next);
                      }}
                      placeholder="Category name"
                      className="max-w-xs font-semibold"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-danger"
                      onClick={() => update("food_plan", data.food_plan.filter((_, i) => i !== cIdx))}
                    >
                      Remove category
                    </Button>
                  </div>
                  {cat.items.map((item, iIdx) => (
                    <div key={iIdx} className="grid gap-2 sm:grid-cols-[1fr_140px_auto]">
                      <Input
                        value={item.name}
                        placeholder="Food item (e.g. Masala Chai)"
                        onChange={(e) => {
                          const next = [...data.food_plan];
                          const items = [...cat.items];
                          items[iIdx] = { ...item, name: e.target.value };
                          next[cIdx] = { ...cat, items };
                          update("food_plan", next);
                        }}
                      />
                      <Input
                        value={item.quantity}
                        placeholder="Qty (e.g. 25 cups)"
                        onChange={(e) => {
                          const next = [...data.food_plan];
                          const items = [...cat.items];
                          items[iIdx] = { ...item, quantity: e.target.value };
                          next[cIdx] = { ...cat, items };
                          update("food_plan", next);
                        }}
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Remove item"
                        onClick={() => {
                          const next = [...data.food_plan];
                          next[cIdx] = { ...cat, items: cat.items.filter((_, j) => j !== iIdx) };
                          update("food_plan", next);
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  ))}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const next = [...data.food_plan];
                      next[cIdx] = { ...cat, items: [...cat.items, { name: "", quantity: "" }] };
                      update("food_plan", next);
                    }}
                  >
                    <Plus className="size-3.5" /> Add item
                  </Button>
                </div>
              ))}
            </div>
          ) : null}

          {step === 3 ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Estimated total budget" htmlFor="w_budget" error={errors.estimated_budget}>
                <Input id="w_budget" type="number" min="0" step="0.01" value={data.estimated_budget} onChange={(e) => update("estimated_budget", e.target.value)} placeholder="1500" />
              </Field>
              <Field label="Expected participants" htmlFor="w_exp" error={errors.expected_participants}>
                <Input id="w_exp" type="number" min="1" value={data.expected_participants} onChange={(e) => update("expected_participants", e.target.value)} placeholder="20" />
              </Field>
              <div className="rounded-xl bg-primary-soft px-4 py-3 text-sm sm:col-span-2">
                Estimated per-person cost: <strong>{estPerPerson === "—" ? "—" : `${data.currency} ${estPerPerson}`}</strong>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <p className="text-sm font-semibold">Budget categories</p>
                {data.budget_categories.map((b, idx) => (
                  <div key={idx} className="grid gap-2 sm:grid-cols-[1fr_160px_auto]">
                    <Input
                      value={b.category}
                      placeholder="Category (e.g. Ingredients, Packaging)"
                      onChange={(e) => {
                        const next = [...data.budget_categories];
                        next[idx] = { ...b, category: e.target.value };
                        update("budget_categories", next);
                      }}
                    />
                    <Input
                      type="number"
                      min="0"
                      value={b.estimated_amount}
                      onChange={(e) => {
                        const next = [...data.budget_categories];
                        next[idx] = { ...b, estimated_amount: Number(e.target.value) || 0 };
                        update("budget_categories", next);
                      }}
                    />
                    <Button type="button" size="icon" variant="ghost" onClick={() => update("budget_categories", data.budget_categories.filter((_, i) => i !== idx))}>
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                ))}
                <Button type="button" size="sm" variant="outline" onClick={() => update("budget_categories", [...data.budget_categories, { category: "", estimated_amount: 0 }])}>
                  <Plus className="size-3.5" /> Add budget category
                </Button>
              </div>
              <label className="flex items-center gap-2 text-sm font-semibold sm:col-span-2">
                <input type="checkbox" checked={data.requires_approval} onChange={(e) => update("requires_approval", e.target.checked)} className="size-4 accent-[rgb(var(--primary))]" />
                Require admin approval before publishing
              </label>
            </div>
          ) : null}

          {step === 4 ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-sm font-semibold sm:col-span-2">
                <input type="checkbox" checked={data.is_free} onChange={(e) => update("is_free", e.target.checked)} className="size-4 accent-[rgb(var(--primary))]" />
                This is a free event (no contribution required)
              </label>
              {!data.is_free ? (
                <>
                  <Field label="Contribution per person" htmlFor="w_amt" error={errors.contribution_amount}>
                    <Input id="w_amt" type="number" min="1" step="0.5" value={data.contribution_amount} onChange={(e) => update("contribution_amount", e.target.value)} />
                  </Field>
                  <Field label="Currency" htmlFor="w_curr">
                    <Select id="w_curr" value={data.currency} onChange={(e) => update("currency", e.target.value as WizardInitial["currency"])}>
                      {["INR", "USD", "EUR", "GBP", "AED"].map((c) => <option key={c}>{c}</option>)}
                    </Select>
                  </Field>
                  <Field label="Verification mode" htmlFor="w_pm">
                    <Select id="w_pm" value={data.payment_method} onChange={(e) => update("payment_method", e.target.value as "manual" | "automated")}>
                      <option value="manual">Manual verification (UPI)</option>
                      <option value="automated">Automated verification (provider webhook)</option>
                    </Select>
                  </Field>
                  <Field label="Event UPI ID (optional override)" htmlFor="w_upi" hint={orgUpiId ? `Org default: ${orgUpiId}` : "Leave blank to use organization UPI settings."}>
                    <Input id="w_upi" value={data.upi_id_override} onChange={(e) => update("upi_id_override", e.target.value)} placeholder={orgUpiId ?? "name@okbank"} />
                  </Field>
                  <p className="rounded-xl bg-warning-soft px-3 py-2 text-xs sm:col-span-2">
                    <strong>Note:</strong> Configuring a UPI ID generates QR codes for members. It does not create automatic payment verification — organizers still verify each transaction unless an automated payment webhook is configured.
                  </p>
                  <label className="flex items-center gap-2 text-sm font-semibold sm:col-span-2">
                    <input type="checkbox" checked={data.proof_required} onChange={(e) => update("proof_required", e.target.checked)} className="size-4 accent-[rgb(var(--primary))]" />
                    Ask participants to upload payment proof screenshot
                  </label>
                  <Field label="Payment instructions" htmlFor="w_pins" className="sm:col-span-2">
                    <Textarea id="w_pins" rows={2} value={data.payment_instructions} onChange={(e) => update("payment_instructions", e.target.value)} placeholder="Pay before deadline and enter your 12-digit UTR." />
                  </Field>
                </>
              ) : (
                <p className="rounded-xl bg-success-soft px-4 py-3 text-sm text-success sm:col-span-2">
                  Participants who join this free event will be confirmed immediately without payment.
                </p>
              )}
            </div>
          ) : null}

          {step === 5 ? (
            <div className="space-y-4 text-sm">
              <h2 className="text-lg font-bold">Review event summary</h2>
              <dl className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-2">
                <div><dt className="text-xs text-muted-foreground">Event</dt><dd className="font-semibold">{data.title} — {data.dish_name}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Category & Venue</dt><dd className="font-semibold capitalize">{data.category} · {data.location}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Date & Time</dt><dd className="font-semibold">{data.event_date} ({data.serving_time.slice(11)})</dd></div>
                <div><dt className="text-xs text-muted-foreground">Registration deadline</dt><dd className="font-semibold">{data.collection_deadline.replace("T", " ")}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Participation</dt><dd className="font-semibold capitalize">{data.participation_scope} · {data.max_participants ? `Max ${data.max_participants}` : "Unlimited"}{data.waitlist_enabled ? " (Waitlist on)" : ""}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Payment</dt><dd className="font-semibold">{data.is_free ? "Free event" : `${data.currency} ${data.contribution_amount} (${data.payment_method})`}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Food categories</dt><dd className="font-semibold">{data.food_plan.filter((c) => c.items.some((i) => i.name.trim())).length} categories configured</dd></div>
                <div><dt className="text-xs text-muted-foreground">Approval</dt><dd className="font-semibold">{data.requires_approval ? "Requires admin approval" : "Direct publish allowed"}</dd></div>
              </dl>

              <div className="flex flex-wrap gap-2 pt-2">
                <Button type="button" variant="outline" disabled={pending} onClick={() => submitWizard("draft")}>
                  {pending ? "Saving…" : "Save as draft"}
                </Button>
                {data.requires_approval ? (
                  <Button type="button" disabled={pending} onClick={() => submitWizard("submit_approval")}>
                    {pending ? "Submitting…" : "Submit for approval"}
                  </Button>
                ) : (
                  <Button type="button" disabled={pending} onClick={() => submitWizard("publish")}>
                    {pending ? "Publishing…" : "Publish and open registration"}
                  </Button>
                )}
              </div>
            </div>
          ) : null}

          <div className="mt-6 flex items-center justify-between border-t border-border pt-4">
            <Button type="button" variant="outline" disabled={step === 0 || pending} onClick={() => setStep((s) => Math.max(0, s - 1))}>
              <ChevronLeft className="size-4" /> Previous
            </Button>
            {step < STEPS.length - 1 ? (
              <Button type="button" onClick={nextStep}>
                Next <ChevronRight className="size-4" />
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
