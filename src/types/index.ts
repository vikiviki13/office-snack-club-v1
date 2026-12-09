export type OrgRole = "admin" | "organizer" | "participant";
export type EventStatus =
  | "draft" | "published" | "open_for_joining" | "collection_closing" | "collection_closed"
  | "preparation_started" | "snacks_ready" | "completed" | "cancelled";
export type PrepStage =
  | "awaiting_collection_closure" | "ready_to_prepare" | "ingredients_purchased" | "preparation_started"
  | "cooking_completed" | "snacks_ready" | "distribution_completed";
export type PaymentStatus = "pending" | "processing" | "awaiting_verification" | "paid" | "failed" | "expired" | "cancelled" | "refunded" | "rejected";

export interface Profile {
  id: string; full_name: string; email: string; phone: string | null; avatar_url: string | null; is_super_admin: boolean;
}
export interface Organization { id: string; name: string; slug: string; timezone: string; is_demo: boolean }
export interface Membership { org_id: string; role: OrgRole; organizations: Organization }
export interface SnackEvent {
  id: string; org_id: string; code: string; title: string; dish_name: string; dish_description: string | null; dish_photo_path: string | null;
  event_date: string; contribution_amount: number; currency: string; collection_deadline: string; serving_time: string; location: string;
  max_participants: number | null; organizer_id: string | null; description: string | null; special_instructions: string | null;
  visibility: "organization" | "invite_link"; payment_method: "manual" | "automated"; status: EventStatus; prep_stage: PrepStage;
  complimentary_portions: number; share_token: string; is_demo: boolean; created_at: string;
}
export interface Participant {
  id: string; event_id: string; user_id: string; status: "joined" | "cancelled"; joined_at: string;
  profiles: Pick<Profile, "full_name" | "email" | "phone"> | null;
}
export interface Payment {
  id: string; org_id: string; event_id: string; participant_id: string; user_id: string; amount: number; currency: string; reference: string;
  status: PaymentStatus; upi_txn_ref: string | null; proof_path: string | null; submitted_at: string | null; verified_at: string | null;
  rejection_reason: string | null; is_demo: boolean; created_at: string;
  provider?: string | null; provider_transaction_id?: string | null; verification_source?: "manual" | "provider" | null;
}
export interface PaymentSettings {
  org_id: string; upi_id: string | null; payee_name: string | null; qr_image_path: string | null; instructions: string | null; preferred_method: "manual" | "automated";
}
export interface Expense {
  id: string; event_id: string; category: string; description: string; amount: number; currency?: string; purchase_date: string; paid_by: string | null; notes: string | null;
}
export interface PrepTask { id: string; event_id: string; kind: "ingredient" | "task"; title: string; quantity: string | null; is_done: boolean; sort_order: number }
export interface NotificationRow { id: string; type: string; title: string; body: string; link: string | null; read_at: string | null; created_at: string }

export type ActionState = { ok?: boolean; error?: string; message?: string; fieldErrors?: Record<string, string>; data?: Record<string, string> };
