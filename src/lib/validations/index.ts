import { z } from "zod";
import { isValidTxnRef, isValidVpa } from "@/lib/payments/upi";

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
export const profileSchema = z.object({ full_name: z.string().trim().min(2, "Enter your name").max(80), phone });

export const orgSchema = z.object({ name: z.string().trim().min(2, "Name is too short").max(80) });
export const organizationTimezoneSchema = z.string().trim().min(1, "Enter an IANA timezone").max(100).refine((zone) => {
  try { new Intl.DateTimeFormat("en", { timeZone: zone }).format(0); return true; } catch { return false; }
}, "Enter a valid IANA timezone, such as Asia/Kolkata or America/New_York");
export const inviteSchema = z.object({
  email: z.union([z.literal(""), emailSchema]).optional().transform((v) => v || undefined),
  role: z.enum(["participant", "organizer", "admin"]),
});

export const eventSchema = z
  .object({
    title: z.string().trim().min(3, "Give the event a title").max(120),
    dish_name: z.string().trim().min(2, "Name the dish").max(80),
    dish_description: optionalText(500),
    event_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the event date"),
    contribution_amount: z.coerce.number({ error: "Enter an amount" }).min(1, "Minimum is 1").max(10000, "Maximum is 10,000"),
    currency: z.enum(["INR", "USD", "EUR", "GBP", "AED"]).default("INR"),
    collection_deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Pick the collection deadline"),
    serving_time: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Pick the serving time"),
    location: z.string().trim().min(2, "Where will it be served?").max(120),
    max_participants: z
      .union([z.literal(""), z.coerce.number().int("Whole numbers only").min(1).max(1000)])
      .optional()
      .transform((v) => (v === "" || v === undefined ? null : v)),
    // Firebase Auth user IDs are opaque strings, not UUIDs.
    organizer_id: z.string().trim().min(1, "Choose an organizer").max(128, "Choose a valid organizer"),
    description: optionalText(1000),
    special_instructions: optionalText(500),
    visibility: z.enum(["organization", "invite_link"]).default("organization"),
    payment_method: z.enum(["manual", "automated"]).default("manual"),
  })
  .refine((v) => v.serving_time >= v.collection_deadline, { path: ["serving_time"], message: "Serving time must be after the deadline" });
export type EventInput = z.input<typeof eventSchema>;
export type EventData = z.output<typeof eventSchema>;

export const submitPaymentSchema = z.object({
  payment_id: z.string().uuid(),
  txn_ref: z.string().refine(isValidTxnRef, "Enter the UPI transaction reference (6–32 letters or digits)"),
});
export const rejectSchema = z.object({ payment_id: z.string().uuid(), reason: z.string().trim().min(3, "Give a short reason").max(200) });
export const paymentSettingsSchema = z.object({
  upi_id: z.string().trim().refine((v) => v === "" || isValidVpa(v), "Enter a valid UPI ID, e.g. name@okbank").transform((v) => v || null),
  payee_name: z.string().trim().max(60).transform((v) => v || null),
  instructions: optionalText(500),
  preferred_method: z.enum(["manual", "automated"]),
});

export const expenseSchema = z.object({
  event_id: z.string().uuid(),
  currency: z.enum(["INR", "USD", "EUR", "GBP", "AED"]).default("INR"),
  category: z.enum(["ingredients", "oil_gas", "packaging", "delivery", "equipment", "other"]),
  description: z.string().trim().min(2, "Describe the expense").max(200),
  amount: z.coerce.number({ error: "Enter an amount" }).min(0).max(1000000),
  purchase_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  paid_by: z.union([z.literal(""), z.string().trim().min(1).max(128)]).transform((v) => v || null),
  notes: optionalText(500),
});
export const taskSchema = z.object({
  event_id: z.string().uuid(),
  kind: z.enum(["ingredient", "task"]),
  title: z.string().trim().min(2, "Add a title").max(120),
  quantity: optionalText(40),
});
