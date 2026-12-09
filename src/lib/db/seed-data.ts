import type { Firestore } from "firebase-admin/firestore";
import { addCalendarDays, dateKeyInTimeZone } from "@/lib/utils/org-date";
import { zonedInputToIso } from "@/lib/utils/format";

/*
 * DEMO seed (development projects only). Every record is flagged is_demo, the organization is named "[DEMO] ...",
 * references start with DEMO-, and the payee UPI ID is fake, so sample rows can never be mistaken for real payments.
 * Logins: demo-admin@osc.demo and demo-user01@osc.demo ... with the password below.
 */
export const DEMO_PASSWORD = "DemoPass123!";
export const DEMO_ORG_ID = "demo-acme-office";
const NAMES = ["Arun", "Bhavna", "Chirag", "Deepa", "Eshan", "Farah", "Gautam", "Hema", "Imran", "Jaya", "Kiran", "Lata", "Manoj", "Nisha", "Omkar", "Priya", "Qasim", "Rhea", "Sameer", "Tara", "Uday", "Vani", "Wasim", "Yash"];
const DISHES = ["Onion Bajji", "Samosa Chaat", "Veg Sandwich", "Masala Corn Cups"];
const COUNTS = [20, 18, 15, 23];
const uid = (i: number) => (i === 0 ? "demo-admin" : `demo-user${String(i).padStart(2, "0")}`);

export interface SeedUser { uid: string; email: string; password: string; name: string }

export async function seedDemo(db: Firestore, createUser: (u: SeedUser) => Promise<void>, now = new Date()): Promise<{ events: number; users: number }> {
  if ((await db.collection("organizations").doc(DEMO_ORG_ID).get()).exists) return { events: 0, users: 0 };
  const iso = (d: Date) => d.toISOString();
  const t = iso(now);
  const timezone = "Asia/Kolkata";
  const day = (offset: number) => addCalendarDays(dateKeyInTimeZone(now, timezone), -offset);
  const writes: { path: string; data: object }[] = [];
  const put = (col: string, id: string, data: object) => writes.push({ path: `${col}/${id}`, data });

  for (let i = 0; i <= 24; i++) {
    const email = i === 0 ? "demo-admin@osc.demo" : `demo-user${String(i).padStart(2, "0")}@osc.demo`;
    const name = i === 0 ? "Demo Admin" : `Demo ${NAMES[(i - 1) % NAMES.length]}`;
    await createUser({ uid: uid(i), email, password: DEMO_PASSWORD, name });
    put("users", uid(i), { full_name: name, email, phone: null, avatar_url: null, is_super_admin: false, created_at: t });
    put("memberships", `${DEMO_ORG_ID}_${uid(i)}`, { org_id: DEMO_ORG_ID, user_id: uid(i), role: i === 0 ? "admin" : "participant", created_at: t });
  }
  put("organizations", DEMO_ORG_ID, { name: "[DEMO] Acme Office", slug: "demo-acme-office", timezone, is_demo: true, created_by: uid(0), created_at: t });
  put("payment_settings", DEMO_ORG_ID, { org_id: DEMO_ORG_ID, upi_id: "demo.payee@okdemo", payee_name: "Demo Payee", qr_image_path: null, instructions: "DEMO ONLY — this UPI ID is fake. Do not send real money.", preferred_method: "manual" });

  for (let e = 1; e <= 4; e++) {
    const evId = `demo-event-${e}`;
    const date = day((e - 1) * 7);
    const open = e === 1;
    const at = (hhmm: string) => zonedInputToIso(`${date}T${hhmm}`, timezone);
    put("events", evId, {
      org_id: DEMO_ORG_ID, code: `EVT-${date.slice(0, 4)}-${String(e).padStart(3, "0")}`, title: `Snack Club — ${DISHES[e - 1]}`, dish_name: DISHES[e - 1], dish_description: null, dish_photo_path: null,
      event_date: date, contribution_amount: 30, currency: "INR", collection_deadline: at("16:00"), serving_time: at("16:45"), location: "Office Cafeteria", max_participants: null,
      organizer_id: uid(0), description: null, special_instructions: null, visibility: "organization", payment_method: "manual",
      status: open ? "open_for_joining" : "completed", prep_stage: open ? "awaiting_collection_closure" : "distribution_completed",
      complimentary_portions: 0, share_token: `demo-token-${e}`, is_demo: true, created_by: uid(0), created_at: t,
    });
    const n = COUNTS[e - 1];
    const paid = open ? 16 : n;
    for (let i = 1; i <= n; i++) {
      const payId = `demo-pay-${e}-${i}`;
      const partId = `${evId}_${uid(i)}`;
      const status = i <= paid ? "paid" : i <= paid + 2 ? "awaiting_verification" : "pending";
      const txn = i <= paid + 2 ? `DEMO${e}${String(i).padStart(8, "0")}` : null;
      put("participants", partId, { event_id: evId, org_id: DEMO_ORG_ID, user_id: uid(i), status: "joined", joined_at: t, cancelled_at: null, payment_id: payId });
      put("payments", payId, {
        org_id: DEMO_ORG_ID, event_id: evId, participant_id: partId, user_id: uid(i), amount: 30, currency: "INR", reference: `DEMO-${e}-${String(i).padStart(3, "0")}`, status,
        upi_txn_ref: txn, proof_path: null, provider: "manual", submitted_at: txn ? t : null, verified_by: status === "paid" ? uid(0) : null, verified_at: status === "paid" ? t : null,
        rejection_reason: null, is_demo: true, created_at: t,
      });
      if (txn) put("txn_locks", `${evId}_${txn}`, { payment_id: payId, created_at: t });
    }
    put("expenses", `demo-exp-${e}-a`, { org_id: DEMO_ORG_ID, event_id: evId, category: "ingredients", description: "Flour, onions and spices", amount: 180 + e * 20, purchase_date: date, paid_by: uid(0), notes: null, created_by: uid(0), attachments: [], created_at: t });
    put("expenses", `demo-exp-${e}-b`, { org_id: DEMO_ORG_ID, event_id: evId, category: "oil_gas", description: "Cooking oil", amount: 120, purchase_date: date, paid_by: uid(0), notes: null, created_by: uid(0), attachments: [], created_at: t });
    [["ingredient", "Onions", "3 kg"], ["ingredient", "Gram flour", "2 kg"], ["task", "Book cafeteria stove", null]].forEach(([kind, title, quantity], k) =>
      put("prep_tasks", `demo-task-${e}-${k}`, { org_id: DEMO_ORG_ID, event_id: evId, kind, title, quantity, is_done: !open, sort_order: k, created_at: t }));
  }

  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    for (const w of writes.slice(i, i + 400)) batch.set(db.doc(w.path), w.data);
    await batch.commit();
  }
  return { events: 4, users: 25 };
}
