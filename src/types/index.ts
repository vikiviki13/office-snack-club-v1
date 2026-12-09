export type OrgRole =
  | "owner"
  | "admin"
  | "organizer"
  | "finance_manager"
  | "payment_verifier"
  | "food_coordinator"
  | "preparation_team"
  | "participant";

export type EventStatus =
  | "draft"
  | "pending_approval"
  | "approved"
  | "published"
  | "open_for_joining"
  | "collection_closing"
  | "collection_closed"
  | "payment_reconciliation"
  | "food_planning"
  | "preparation_started"
  | "snacks_ready"
  | "distribution_completed"
  | "financial_reconciliation"
  | "completed"
  | "closed"
  | "cancelled";

export type PrepStage =
  | "awaiting_collection_closure"
  | "ready_to_prepare"
  | "ingredients_purchased"
  | "preparation_started"
  | "cooking_completed"
  | "snacks_ready"
  | "distribution_completed";

export type PaymentStatus = "pending" | "awaiting_verification" | "paid" | "failed" | "expired" | "refunded" | "rejected";
export type RefundStatus = "requested" | "approved" | "rejected" | "processing" | "completed" | "failed";

export interface PaymentHistoryEntry {
  action: "submitted" | "verified" | "rejected" | "resubmission_requested" | "refund_requested" | "refunded" | "provider_verified" | "provider_failed";
  actor_id: string | null;
  timestamp: string;
  upi_txn_ref?: string | null;
  proof_path?: string | null;
  note?: string | null;
}

export interface RefundRecord {
  id: string;
  org_id: string;
  event_id: string;
  payment_id: string;
  user_id: string;
  amount: number;
  currency: string;
  reason: string;
  mode: "manual" | "provider";
  status: RefundStatus;
  requested_by: string;
  approved_by: string | null;
  processed_by: string | null;
  payment_reference: string;
  refund_reference: string | null;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export type EventCategory = "snacks" | "breakfast" | "lunch" | "dinner" | "beverages" | "celebration" | "other";
export type ParticipationScope = "organization" | "department" | "groups";
export type RegistrationStatus = "pending_approval" | "joined" | "waitlisted" | "cancelled";
export type DietaryPreference = "vegetarian" | "non_vegetarian" | "vegan" | "other";
export type AttendanceStatus = "not_checked_in" | "checked_in" | "absent";
export type DistributionStatus = "pending" | "distributed" | "uncollected";

export interface AttendanceRecord {
  status: AttendanceStatus;
  actor_id: string;
  timestamp: string;
  note?: string | null;
}

export interface FoodPlanItem {
  name: string;
  quantity: string;
  notes?: string;
  serving_size?: string;
  dietary_category?: DietaryPreference | "all";
  expected_qty?: number;
  approved_qty?: number;
  recipe_id?: string | null;
}

export type UnitOfMeasure = "kg" | "g" | "l" | "ml" | "pcs" | "packets";
export type PurchaseStatus = "planned" | "ordered" | "purchased" | "cancelled";
export type PrepTaskStatus = "not_started" | "in_progress" | "blocked" | "completed";
export type PrepTaskPriority = "low" | "medium" | "high";
export type PrepChecklistCategory =
  | "ingredient_prep"
  | "cooking"
  | "packaging"
  | "hygiene"
  | "quality_inspection"
  | "serving_setup"
  | "distribution_readiness";

export interface IngredientRecord {
  id: string;
  org_id: string;
  name: string;
  category: string;
  unit: UnitOfMeasure;
  available_qty: number;
  min_stock_level: number;
  estimated_unit_price: number;
  supplier: string | null;
  updated_at: string;
  created_at: string;
}

export interface RecipeIngredient {
  ingredient_id?: string | null;
  name: string;
  quantity: number;
  unit: UnitOfMeasure;
}

export interface RecipeTemplate {
  id: string;
  org_id: string;
  name: string;
  category: string;
  servings: number;
  prep_time_minutes: number;
  instructions: string | null;
  ingredients: RecipeIngredient[];
  created_by: string;
  created_at: string;
}

export interface PurchaseItem {
  id: string;
  org_id: string;
  event_id: string;
  ingredient_id: string | null;
  ingredient_name: string;
  unit: UnitOfMeasure;
  calculated_qty: number;
  approved_qty: number;
  available_qty: number;
  shortage_qty: number;
  estimated_cost: number;
  actual_cost: number | null;
  supplier: string | null;
  status: PurchaseStatus;
  purchase_date: string | null;
  created_at: string;
}

export interface PrepChecklistItem {
  id: string;
  org_id: string;
  event_id: string;
  category: PrepChecklistCategory;
  title: string;
  mandatory: boolean;
  is_done: boolean;
  completed_by: string | null;
  completed_at: string | null;
}

export interface FoodPlanCategory {
  id: string;
  name: string;
  items: FoodPlanItem[];
}

export interface BudgetCategory {
  category: string;
  estimated_amount: number;
}

export interface StatusTransitionRecord {
  from: EventStatus;
  to: EventStatus;
  actor_id: string;
  timestamp: string;
  reason: string | null;
}

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  avatar_url: string | null;
  is_super_admin: boolean;
  employee_id?: string | null;
  department?: string | null;
}

export interface ApprovalHierarchyConfig {
  event_approval_roles: OrgRole[];
  expense_approval_roles: OrgRole[];
  refund_approval_roles: OrgRole[];
  settlement_approval_roles: OrgRole[];
}

export interface NotificationPreferencesConfig {
  email_enabled: boolean;
  in_app_enabled: boolean;
  event_reminders: boolean;
  payment_updates: boolean;
  approval_requests: boolean;
  task_reminders: boolean;
}

export interface EventDefaultsConfig {
  location?: string;
  contribution_amount?: number;
  visibility?: "organization" | "invite_link";
  requires_approval?: boolean;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  is_demo: boolean;
  logo_path?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  default_currency?: "INR" | "USD" | "EUR" | "GBP" | "AED";
  date_format?: "DD/MM/YYYY" | "MM/DD/YYYY" | "YYYY-MM-DD";
  event_defaults?: EventDefaultsConfig;
  approval_hierarchy?: ApprovalHierarchyConfig;
  notification_preferences?: NotificationPreferencesConfig;
}

export interface Membership {
  org_id: string;
  role: OrgRole;
  organizations: Organization;
}

export interface SnackEvent {
  id: string;
  org_id: string;
  code: string;
  title: string;
  dish_name: string;
  dish_description: string | null;
  dish_photo_path: string | null;
  event_date: string;
  contribution_amount: number;
  currency: string;
  collection_deadline: string;
  serving_time: string;
  end_time?: string | null;
  location: string;
  max_participants: number | null;
  organizer_id: string | null;
  description: string | null;
  special_instructions: string | null;
  visibility: "organization" | "invite_link";
  payment_method: "manual" | "automated";
  status: EventStatus;
  prep_stage: PrepStage;
  complimentary_portions: number;
  share_token: string;
  is_demo: boolean;
  created_at: string;
  // Extended wizard & lifecycle fields (optional for backward compatibility with existing docs)
  category?: EventCategory;
  participation_scope?: ParticipationScope;
  target_departments?: string[];
  target_groups?: string[];
  waitlist_enabled?: boolean;
  waitlist_auto_promote?: boolean;
  registration_requires_approval?: boolean;
  registration_requirements?: string | null;
  food_plan?: FoodPlanCategory[];
  estimated_budget?: number | null;
  expected_participants?: number | null;
  budget_categories?: BudgetCategory[];
  requires_approval?: boolean;
  is_free?: boolean;
  proof_required?: boolean;
  payment_instructions?: string | null;
  upi_id_override?: string | null;
  is_archived?: boolean;
  status_history?: StatusTransitionRecord[];
  cancellation_reason?: string | null;
  cancelled_at?: string | null;
  closed_at?: string | null;
}

export interface EventTemplate {
  id: string;
  org_id: string;
  name: string;
  description: string | null;
  category: EventCategory;
  dish_name: string;
  dish_description: string | null;
  contribution_amount: number;
  currency: string;
  location: string;
  is_free: boolean;
  participation_scope: ParticipationScope;
  waitlist_enabled: boolean;
  food_plan: FoodPlanCategory[];
  estimated_budget: number | null;
  requires_approval: boolean;
  created_by: string;
  created_at: string;
}

export interface Participant {
  id: string;
  event_id: string;
  user_id: string;
  status: RegistrationStatus;
  joined_at: string;
  waitlist_position?: number | null;
  offer_expires_at?: string | null;
  dietary_preference?: DietaryPreference | null;
  dietary_notes?: string | null;
  allergies?: string | null;
  attendance_status?: AttendanceStatus;
  checked_in_at?: string | null;
  checked_in_by?: string | null;
  attendance_history?: AttendanceRecord[];
  distribution_status?: DistributionStatus;
  distributed_at?: string | null;
  distributed_by?: string | null;
  allocated_portions?: number;
  profiles: Pick<Profile, "full_name" | "email" | "phone" | "employee_id" | "department"> | null;
}

export interface Payment {
  id: string;
  org_id: string;
  event_id: string;
  participant_id: string;
  user_id: string;
  amount: number;
  currency: string;
  reference: string;
  status: PaymentStatus;
  upi_txn_ref: string | null;
  proof_path: string | null;
  submitted_at: string | null;
  verified_at: string | null;
  rejection_reason: string | null;
  provider?: string;
  submission_history?: PaymentHistoryEntry[];
  is_demo: boolean;
  created_at: string;
}

export interface PaymentSettings {
  org_id: string;
  upi_id: string | null;
  payee_name: string | null;
  qr_image_path: string | null;
  instructions: string | null;
  preferred_method: "manual" | "automated";
}

export type ExpenseApprovalStatus = "draft" | "submitted" | "pending_approval" | "approved" | "rejected" | "paid";
export type ExpensePaymentStatus = "unpaid" | "partially_reimbursed" | "paid";

export interface ExpenseHistoryEntry {
  action: "created" | "edited" | "submitted" | "approved" | "rejected" | "reimbursed";
  actor_id: string;
  timestamp: string;
  previous_amount?: number | null;
  new_amount?: number | null;
  note?: string | null;
}

export interface ExpenseCategoryRecord {
  id: string;
  org_id: string;
  name: string;
  slug: string;
  created_at: string;
}

export interface Expense {
  id: string;
  org_id?: string;
  event_id: string;
  category: string;
  description: string;
  amount: number;
  approved_amount?: number | null;
  reimbursed_amount?: number;
  purchase_date: string;
  payment_method?: "upi" | "cash" | "card" | "bank_transfer";
  paid_by: string | null;
  created_by?: string | null;
  notes: string | null;
  approval_status?: ExpenseApprovalStatus;
  payment_status?: ExpensePaymentStatus;
  approved_by?: string | null;
  approved_at?: string | null;
  rejection_reason?: string | null;
  reimbursement_date?: string | null;
  reimbursement_reference?: string | null;
  history?: ExpenseHistoryEntry[];
  attachments?: { path: string; name: string }[];
}

export interface PrepTask {
  id: string;
  event_id: string;
  kind: "ingredient" | "task";
  title: string;
  quantity: string | null;
  is_done: boolean;
  sort_order: number;
  description?: string | null;
  assigned_to?: string | null;
  due_date?: string | null;
  priority?: PrepTaskPriority;
  status?: PrepTaskStatus;
  checklist?: { text: string; done: boolean }[];
  attachments?: { path: string; name: string }[];
}

export interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export interface AuditLogEntry {
  id: string;
  org_id: string | null;
  event_id?: string | null;
  actor_id: string | null;
  action: string;
  entity_type?: string;
  entity_id?: string;
  previous_state?: Record<string, unknown> | null;
  new_state?: Record<string, unknown> | null;
  reason?: string | null;
  details?: Record<string, unknown>;
  created_at: string;
}

export type SettlementStatus =
  | "not_started"
  | "in_progress"
  | "pending_review"
  | "reconciliation_required"
  | "reconciled"
  | "closed";

export interface EventSettlementMetrics {
  expectedCollection: number;
  verifiedPayments: number;
  completedRefunds: number;
  netCollection: number;
  submittedExpenses: number;
  approvedExpenses: number;
  paidExpenses: number;
  pendingExpenses: number;
  totalReimbursementObligations: number;
  reimbursementsPaid: number;
  outstandingReimbursements: number;
  outstandingObligations: number;
  availableBalance: number;
  reconciledPosition: number;
}

export interface EventSettlement {
  id: string;
  org_id: string;
  event_id: string;
  version: number;
  status: SettlementStatus;
  snapshot: EventSettlementMetrics;
  discrepancies: string | null;
  notes: string | null;
  exception_reason: string | null;
  reviewed_by: string | null;
  approved_by: string | null;
  closed_at: string | null;
  created_by: string;
  created_at: string;
}

export type ActionState = {
  ok?: boolean;
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  data?: Record<string, string>;
};
