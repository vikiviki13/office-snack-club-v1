import { z } from "zod";
import { isValidTxnRef, isValidVpa } from "@/lib/payments/upi";

/** Matches Firestore 20-char hex IDs, seeded IDs, UUIDs, and Firebase Auth UIDs. */
export const firestoreIdSchema = z
  .string()
  .trim()
  .min(1, "ID is required")
  .max(128, "ID is too long")
  .regex(/^[A-Za-z0-9_-]+$/, "Invalid ID format");

const phone = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v.replace(/[\s()-]/g, "") : undefined))
  .refine((v) => !v || /^\+?[0-9]{8,15}$/.test(v), "Enter a valid mobile number, e.g. +919876543210");

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters`)
    .optional()
    .transform((v) => (v ? v : undefined));

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address"));
export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(72, "Use 72 characters or fewer")
  .refine((v) => /[A-Za-z]/.test(v) && /[0-9]/.test(v), "Include at least one letter and one number");

export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1, "Enter your password") });
export const registerSchema = z.object({
  full_name: z.string().trim().min(2, "Enter your name").max(80),
  email: emailSchema,
  phone,
  password: passwordSchema,
});
export const forgotSchema = z.object({ email: emailSchema });
export const resetSchema = z.object({ password: passwordSchema });
export const profileSchema = z.object({
  full_name: z.string().trim().min(2, "Enter your name").max(80),
  phone,
  employee_id: optionalText(40),
  department: optionalText(60),
});

export const orgRoleSchema = z.enum([
  "owner",
  "admin",
  "organizer",
  "finance_manager",
  "payment_verifier",
  "food_coordinator",
  "preparation_team",
  "participant",
]);

export const orgSchema = z.object({ name: z.string().trim().min(2, "Name is too short").max(80) });
export const inviteSchema = z.object({
  email: z.union([z.literal(""), emailSchema]).optional().transform((v) => v || undefined),
  role: orgRoleSchema,
});

export const orgSettingsSchema = z.object({
  name: z.string().trim().min(2, "Organization name is too short").max(80),
  contact_email: z.union([z.literal(""), emailSchema]).optional().transform((v) => v || null),
  contact_phone: phone.transform((v) => v ?? null),
  timezone: z.string().trim().min(2).max(60),
  default_currency: z.enum(["INR", "USD", "EUR", "GBP", "AED"]).default("INR"),
  date_format: z.enum(["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"]).default("DD/MM/YYYY"),
  default_location: optionalText(120),
  default_contribution: z.coerce.number().min(0).max(10000).default(30),
  default_visibility: z.enum(["organization", "invite_link"]).default("organization"),
  default_requires_approval: z.boolean().default(false),
});

export const eventSchema = z
  .object({
    title: z.string().trim().min(3, "Give the event a title").max(120),
    dish_name: z.string().trim().min(2, "Name the dish").max(80),
    dish_description: optionalText(500),
    event_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the event date"),
    contribution_amount: z.coerce.number({ error: "Enter an amount" }).min(0, "Minimum is 0").max(10000, "Maximum is 10,000"),
    currency: z.enum(["INR", "USD", "EUR", "GBP", "AED"]).default("INR"),
    collection_deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Pick the collection deadline"),
    serving_time: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Pick the serving time"),
    end_time: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Pick the end time")]).optional().transform((v) => v || undefined),
    location: z.string().trim().min(2, "Where will it be served?").max(120),
    max_participants: z
      .union([z.literal(""), z.coerce.number().int("Whole numbers only").min(1).max(1000)])
      .optional()
      .transform((v) => (v === "" || v === undefined ? null : v)),
    organizer_id: firestoreIdSchema,
    description: optionalText(1000),
    special_instructions: optionalText(500),
    visibility: z.enum(["organization", "invite_link"]).default("organization"),
    payment_method: z.enum(["manual", "automated"]).default("manual"),
    category: z.enum(["snacks", "breakfast", "lunch", "dinner", "beverages", "celebration", "other"]).default("snacks"),
    is_free: z.union([z.boolean(), z.literal("true"), z.literal("false"), z.literal("on")]).optional().transform((v) => v === true || v === "true" || v === "on"),
  })
  .refine((v) => v.is_free || v.contribution_amount >= 1, { path: ["contribution_amount"], message: "Minimum contribution for paid events is 1" })
  .refine((v) => v.serving_time >= v.collection_deadline, { path: ["serving_time"], message: "Serving time must be after the deadline" })
  .refine((v) => !v.end_time || v.end_time >= v.serving_time, { path: ["end_time"], message: "End time must be after start time" });

export type EventInput = z.input<typeof eventSchema>;
export type EventData = z.output<typeof eventSchema>;

export const foodPlanItemSchema = z.object({
  name: z.string().trim().min(1, "Item name required").max(80),
  quantity: z.string().trim().max(40).default(""),
  notes: z.string().trim().max(120).optional(),
});

export const foodPlanCategorySchema = z.object({
  id: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1, "Category name required").max(40),
  items: z.array(foodPlanItemSchema).max(50),
});

export const budgetCategorySchema = z.object({
  category: z.string().trim().min(1).max(40),
  estimated_amount: z.coerce.number().min(0).max(1000000),
});

export const eventWizardSchema = eventSchema.safeExtend({
  participation_scope: z.enum(["organization", "department", "groups"]).default("organization"),
  target_departments: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  target_groups: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  waitlist_enabled: z.boolean().default(false),
  registration_requirements: optionalText(300),
  food_plan: z.array(foodPlanCategorySchema).max(20).default([]),
  estimated_budget: z.union([z.literal(""), z.coerce.number().min(0).max(1000000)]).optional().transform((v) => (v === "" || v === undefined ? null : v)),
  expected_participants: z.union([z.literal(""), z.coerce.number().int().min(1).max(1000)]).optional().transform((v) => (v === "" || v === undefined ? null : v)),
  budget_categories: z.array(budgetCategorySchema).max(20).default([]),
  requires_approval: z.boolean().default(false),
  proof_required: z.boolean().default(false),
  payment_instructions: optionalText(500),
  upi_id_override: z.string().trim().refine((v) => v === "" || isValidVpa(v), "Enter a valid UPI ID, e.g. name@okbank").optional().transform((v) => v || null),
});

export const submitPaymentSchema = z.object({
  payment_id: firestoreIdSchema,
  txn_ref: z.string().refine(isValidTxnRef, "Enter the UPI transaction reference (6–32 letters or digits)"),
});

export const rejectSchema = z.object({
  payment_id: firestoreIdSchema,
  reason: z.string().trim().min(3, "Give a short reason").max(200),
});

export const cancelEventSchema = z.object({
  event_id: firestoreIdSchema,
  reason: z.string().trim().min(3, "Provide a cancellation reason").max(300),
});

export const paymentSettingsSchema = z.object({
  upi_id: z.string().trim().refine((v) => v === "" || isValidVpa(v), "Enter a valid UPI ID, e.g. name@okbank").transform((v) => v || null),
  payee_name: z.string().trim().max(60).transform((v) => v || null),
  instructions: optionalText(500),
  preferred_method: z.enum(["manual", "automated"]),
});

export const expenseSchema = z.object({
  event_id: firestoreIdSchema,
  category: z.string().trim().min(2, "Choose a category").max(40),
  description: z.string().trim().min(2, "Describe the expense").max(200),
  amount: z.coerce.number({ error: "Enter an amount" }).min(0).max(1000000),
  purchase_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  payment_method: z.enum(["upi", "cash", "card", "bank_transfer"]).default("upi"),
  paid_by: z.union([z.literal(""), firestoreIdSchema]).transform((v) => v || null),
  notes: optionalText(500),
});

export const expenseEditSchema = expenseSchema.extend({
  expense_id: firestoreIdSchema,
});

export const expenseRejectSchema = z.object({
  expense_id: firestoreIdSchema,
  reason: z.string().trim().min(3, "Provide a rejection reason").max(200),
});

export const reimbursementSchema = z.object({
  expense_id: firestoreIdSchema,
  amount: z.coerce.number().positive("Reimbursement amount must be > 0").max(1000000),
  reimbursement_reference: z.string().trim().min(3, "Enter a payout reference").max(64),
  reimbursement_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick reimbursement date"),
});

export const expenseCategorySchema = z.object({
  name: z.string().trim().min(2, "Category name required").max(40),
});

export const settlementReviewSchema = z.object({
  event_id: firestoreIdSchema,
  status: z.enum(["not_started", "in_progress", "pending_review", "reconciliation_required", "reconciled"]),
  discrepancies: optionalText(500),
  notes: optionalText(1000),
  exception_reason: optionalText(300),
});

export const settlementCloseSchema = z.object({
  event_id: firestoreIdSchema,
  discrepancies: optionalText(500),
  notes: optionalText(1000),
  exception_reason: optionalText(300),
});

export const taskSchema = z.object({
  event_id: firestoreIdSchema,
  kind: z.enum(["ingredient", "task"]),
  title: z.string().trim().min(2, "Add a title").max(120),
  quantity: optionalText(40),
});

export const templateSchema = z.object({
  name: z.string().trim().min(2, "Template name required").max(80),
  description: optionalText(300),
  event_id: firestoreIdSchema,
});

export const joinDietarySchema = z.object({
  dietary_preference: z.enum(["vegetarian", "non_vegetarian", "vegan", "other"]).optional(),
  dietary_notes: optionalText(120),
  allergies: optionalText(200),
});

export const attendanceSchema = z.object({
  event_id: firestoreIdSchema,
  participant_id: firestoreIdSchema,
  status: z.enum(["not_checked_in", "checked_in", "absent"]),
  correction: z.boolean().default(false),
  note: optionalText(200),
});

export const distributionSchema = z.object({
  event_id: firestoreIdSchema,
  participant_id: firestoreIdSchema,
  status: z.enum(["pending", "distributed", "uncollected"]),
});

export const resubmitRequestSchema = z.object({
  payment_id: firestoreIdSchema,
  reason: z.string().trim().min(3, "Give a short reason").max(200),
});

export const refundRequestSchema = z.object({
  payment_id: firestoreIdSchema,
  amount: z.coerce.number({ error: "Enter refund amount" }).positive("Amount must be greater than 0"),
  reason: z.string().trim().min(3, "Provide a refund reason").max(300),
});

export const refundCompleteSchema = z.object({
  refund_id: firestoreIdSchema,
  refund_reference: z.string().trim().min(3, "Enter the refund reference / UTR").max(64),
});

export const refundFailSchema = z.object({
  refund_id: firestoreIdSchema,
  reason: z.string().trim().min(3, "Provide a failure or rejection reason").max(200),
});

export const unitSchema = z.enum(["kg", "g", "l", "ml", "pcs", "packets"]);

export const ingredientSchema = z.object({
  id: firestoreIdSchema.optional(),
  name: z.string().trim().min(2, "Ingredient name required").max(80),
  category: z.string().trim().min(2, "Category required").max(40),
  unit: unitSchema,
  available_qty: z.coerce.number().min(0, "Cannot be negative").max(100000),
  min_stock_level: z.coerce.number().min(0).max(100000).default(0),
  estimated_unit_price: z.coerce.number().min(0).max(100000).default(0),
  supplier: optionalText(100),
});

export const recipeSchema = z.object({
  name: z.string().trim().min(2, "Recipe name required").max(80),
  category: z.string().trim().min(2).max(40).default("snacks"),
  servings: z.coerce.number().int().min(1, "At least 1 serving").max(5000),
  prep_time_minutes: z.coerce.number().int().min(1).max(1440).default(30),
  instructions: optionalText(2000),
  ingredients: z
    .array(
      z.object({
        ingredient_id: firestoreIdSchema.nullable().optional(),
        name: z.string().trim().min(1).max(80),
        quantity: z.coerce.number().positive("Quantity must be > 0"),
        unit: unitSchema,
      }),
    )
    .min(1, "Add at least one ingredient")
    .max(50),
});

export const purchaseUpdateSchema = z.object({
  item_id: firestoreIdSchema,
  event_id: firestoreIdSchema,
  approved_qty: z.coerce.number().min(0).max(100000).optional(),
  status: z.enum(["planned", "ordered", "purchased", "cancelled"]),
  actual_cost: z.union([z.literal(""), z.coerce.number().min(0).max(1000000)]).optional().transform((v) => (v === "" || v === undefined ? null : v)),
  supplier: optionalText(100),
  purchase_date: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional().transform((v) => v || null),
});

export const prepChecklistSchema = z.object({
  event_id: firestoreIdSchema,
  category: z.enum([
    "ingredient_prep",
    "cooking",
    "packaging",
    "hygiene",
    "quality_inspection",
    "serving_setup",
    "distribution_readiness",
  ]),
  title: z.string().trim().min(2, "Title required").max(120),
  mandatory: z.boolean().default(false),
});
