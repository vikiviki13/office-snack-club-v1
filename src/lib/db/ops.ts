import "server-only";
import { randomBytes } from "crypto";
import { C, DomainError, db, getById, listWhere, membershipId, newId, nowIso, participantId, sha256 } from "./core";
import { formatTime } from "@/lib/utils/format";
import type { EventStatus, Membership, OrgRole, Payment, PrepStage, SnackEvent } from "@/types";

/*
 * Business rules. Everything that changes money, membership or event state lives here, runs on the server with the
 * Admin SDK, and checks the caller's role itself. Firestore rules deny all client writes, so this is the only write path.
 */

type Writer = { set(ref: FirebaseFirestore.DocumentReference, data: object): unknown };
type Ev = SnackEvent;
type Part = { id: string; event_id: string; org_id: string; user_id: string; status: "joined" | "cancelled"; joined_at: string; cancelled_at: string | null; payment_id: string };
type Pay = Payment & { id: string };

const ref = (col: string, id: string) => db().collection(col).doc(id);
const uniq = (a: string[]) => [...new Set(a)];

// ------------------------------------------------------------------ authorization
export async function getRole(orgId: string, uid: string): Promise<OrgRole | null> {
  const m = await getById<Membership>(C.memberships, membershipId(orgId, uid));
  return m?.role ?? null;
}
export async function isSuperAdmin(uid: string): Promise<boolean> {
  return Boolean((await getById<{ is_super_admin?: boolean }>(C.users, uid))?.is_super_admin);
}
export async function assertMember(orgId: string, uid: string): Promise<OrgRole | "super"> {
  if (await isSuperAdmin(uid)) return "super";
  const r = await getRole(orgId, uid);
  if (!r) throw new DomainError("Not allowed");
  return r;
}
export async function assertManager(orgId: string, uid: string, adminOnly = false): Promise<void> {
  if (await isSuperAdmin(uid)) return;
  const r = await getRole(orgId, uid);
  if (!r || r === "participant" || (adminOnly && r !== "admin")) throw new DomainError("Not allowed");
}

// ------------------------------------------------------------------ small writers
function log(w: Writer, orgId: string | null, eventId: string | null, actor: string | null, action: string, details: object = {}) {
  w.set(ref(C.activity, newId()), { org_id: orgId, event_id: eventId, actor_id: actor, action, details, created_at: nowIso() });
}
function notify(w: Writer, orgId: string, eventId: string | null, users: string[], type: string, title: string, body: string, link: string) {
  for (const u of uniq(users)) w.set(ref(C.notifications, newId()), { org_id: orgId, event_id: eventId, user_id: u, type, title, body, link, read_at: null, created_at: nowIso() });
}

// ------------------------------------------------------------------ organizations
export async function createOrganization(uid: string, name: string): Promise<string> {
  const clean = name.trim();
  if (clean.length < 2) throw new DomainError("Organization name is too short");
  const id = newId();
  const slug = clean.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" + randomBytes(2).toString("hex");
  const batch = db().batch();
  const t = nowIso();
  batch.set(ref(C.orgs, id), { name: clean, slug, timezone: "Asia/Kolkata", is_demo: false, created_by: uid, created_at: t });
  batch.set(ref(C.memberships, membershipId(id, uid)), { org_id: id, user_id: uid, role: "admin", created_at: t });
  batch.set(ref(C.paymentSettings, id), { org_id: id, upi_id: null, payee_name: null, qr_image_path: null, instructions: null, preferred_method: "manual" });
  log(batch, id, null, uid, "organization.created", { name: clean });
  await batch.commit();
  return id;
}

export async function createInvitation(actor: string, orgId: string, email: string | undefined, role: OrgRole): Promise<string> {
  await assertManager(orgId, actor, role !== "participant");
  const token = randomBytes(24).toString("base64url");
  await ref(C.invitations, newId()).set({
    org_id: orgId, email: email?.toLowerCase() ?? null, role, token_hash: sha256(token),
    expires_at: new Date(Date.now() + 7 * 86400000).toISOString(), accepted_at: null, created_by: actor, created_at: nowIso(),
  });
  return token; // shown once; only the hash is stored
}

export async function acceptInvitation(uid: string, token: string): Promise<string> {
  const found = await listWhere<{ org_id: string; email: string | null; role: OrgRole; expires_at: string; accepted_at: string | null }>(C.invitations, ["token_hash", sha256(token)]);
  const inv = found[0];
  if (!inv || inv.accepted_at || new Date(inv.expires_at) < new Date()) throw new DomainError("This invitation is invalid or has expired");
  const me = await getById<{ email: string }>(C.users, uid);
  if (inv.email && inv.email.toLowerCase() !== (me?.email ?? "").toLowerCase()) throw new DomainError("This invitation was sent to a different email address");
  const batch = db().batch();
  const mRef = ref(C.memberships, membershipId(inv.org_id, uid));
  if (!(await mRef.get()).exists) batch.set(mRef, { org_id: inv.org_id, user_id: uid, role: inv.role, created_at: nowIso() });
  batch.update(ref(C.invitations, inv.id), { accepted_at: nowIso(), accepted_by: uid });
  log(batch, inv.org_id, null, uid, "member.joined", { role: inv.role });
  await batch.commit();
  return inv.org_id;
}

// ------------------------------------------------------------------ events
export type EventRow = Omit<Ev, "id" | "org_id" | "code" | "status" | "prep_stage" | "complimentary_portions" | "share_token" | "is_demo" | "created_at" | "dish_photo_path">;

export async function createEvent(actor: string, orgId: string, row: EventRow, photoPath?: string | null): Promise<string> {
  await assertManager(orgId, actor);
  const id = newId();
  const year = row.event_date.slice(0, 4);
  await db().runTransaction(async (tx) => {
    const cRef = ref(C.counters, `ev_${orgId}_${year}`);
    const n = ((await tx.get(cRef)).data()?.n as number | undefined) ?? 0;
    tx.set(cRef, { n: n + 1 });
    tx.set(ref(C.events, id), {
      ...row, org_id: orgId, code: `EVT-${year}-${String(n + 1).padStart(3, "0")}`, status: "draft", prep_stage: "awaiting_collection_closure",
      complimentary_portions: 0, share_token: randomBytes(16).toString("hex"), is_demo: false, dish_photo_path: photoPath ?? null,
      created_by: actor, created_at: nowIso(),
    });
  });
  return id;
}

export async function updateEvent(actor: string, eventId: string, row: Partial<EventRow> & { dish_photo_path?: string | null }): Promise<void> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) throw new DomainError("Event not found");
  await assertManager(ev.org_id, actor);
  await ref(C.events, eventId).update(row);
}

export async function deleteDraftEvent(actor: string, eventId: string): Promise<void> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) return;
  await assertManager(ev.org_id, actor);
  if (ev.status !== "draft") throw new DomainError("Only drafts can be deleted");
  await ref(C.events, eventId).delete();
}

export async function setComplimentary(actor: string, eventId: string, n: number): Promise<void> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) throw new DomainError("Event not found");
  await assertManager(ev.org_id, actor);
  await ref(C.events, eventId).update({ complimentary_portions: Math.max(0, Math.min(500, Math.floor(n) || 0)) });
}

const TRANSITIONS: Record<EventStatus, EventStatus[]> = {
  draft: ["published", "open_for_joining", "cancelled"],
  published: ["open_for_joining", "draft", "cancelled"],
  open_for_joining: ["collection_closing", "collection_closed", "cancelled"],
  collection_closing: ["open_for_joining", "collection_closed", "cancelled"],
  collection_closed: ["open_for_joining", "preparation_started", "cancelled"],
  preparation_started: ["snacks_ready", "cancelled"],
  snacks_ready: ["completed", "cancelled"],
  completed: [],
  cancelled: ["draft"],
};

function defaultStage(status: EventStatus, current: PrepStage): PrepStage {
  if (["draft", "published", "open_for_joining", "collection_closing"].includes(status)) return "awaiting_collection_closure";
  if (status === "collection_closed") return "ready_to_prepare";
  if (status === "preparation_started") return ["awaiting_collection_closure", "ready_to_prepare", "ingredients_purchased"].includes(current) ? "preparation_started" : current;
  if (status === "snacks_ready") return "snacks_ready";
  if (status === "completed") return "distribution_completed";
  return current;
}

async function transition(actor: string, eventId: string, to: EventStatus, opts: { stage?: PrepStage; validate: boolean }): Promise<void> {
  await db().runTransaction(async (tx) => {
    const evSnap = await tx.get(ref(C.events, eventId));
    if (!evSnap.exists) throw new DomainError("Event not found");
    const ev = { ...(evSnap.data() as Ev), id: eventId };
    if (opts.validate && !TRANSITIONS[ev.status].includes(to)) throw new DomainError(`Cannot move an event from ${ev.status.replaceAll("_", " ")} to ${to.replaceAll("_", " ")}`);
    const [paySnap, partSnap, memSnap, orgSnap] = await Promise.all([
      tx.get(db().collection(C.payments).where("event_id", "==", eventId)),
      tx.get(db().collection(C.participants).where("event_id", "==", eventId)),
      tx.get(db().collection(C.memberships).where("org_id", "==", ev.org_id)),
      tx.get(ref(C.orgs, ev.org_id)),
    ]);
    const pays = paySnap.docs.map((d) => ({ ...(d.data() as Payment), id: d.id }));
    const parts = partSnap.docs.map((d) => ({ ...(d.data() as Part), id: d.id }));
    const tz = (orgSnap.data()?.timezone as string) ?? "Asia/Kolkata";

    tx.update(ref(C.events, eventId), { status: to, prep_stage: opts.stage ?? defaultStage(to, ev.prep_stage) });
    if (to === "collection_closed") {
      for (const p of pays) if (p.status === "pending") tx.update(ref(C.payments, p.id), { status: "expired" });
    } else if (to === "open_for_joining" && ["collection_closed", "collection_closing"].includes(ev.status)) {
      const joined = new Set(parts.filter((p) => p.status === "joined").map((p) => p.id));
      for (const p of pays) if (p.status === "expired" && joined.has(p.participant_id)) tx.update(ref(C.payments, p.id), { status: "pending" });
    }
    log(tx, ev.org_id, eventId, actor, `event.status.${to}`, { from: ev.status, to });

    const time = formatTime(ev.serving_time, tz);
    const link = `/events/${eventId}`;
    const joinedUsers = parts.filter((p) => p.status === "joined").map((p) => p.user_id);
    const paidUsers = pays.filter((p) => p.status === "paid").map((p) => p.user_id);
    if ((to === "published" || to === "open_for_joining") && ev.status === "draft") {
      notify(tx, ev.org_id, eventId, memSnap.docs.map((d) => d.data().user_id as string).filter((u) => u !== actor), "event_published", `🥘 ${ev.dish_name} is on the menu`,
        `${ev.title} — ${ev.currency} ${ev.contribution_amount} per person. Serving ${time} at ${ev.location}.`, link);
    } else if (to === "collection_closed") notify(tx, ev.org_id, eventId, joinedUsers, "collection_closed", "Collection closed", `Payments for ${ev.dish_name} are now closed.`, link);
    else if (to === "preparation_started") notify(tx, ev.org_id, eventId, paidUsers, "preparation_started", "Cooking has started", `${ev.dish_name} is being prepared.`, link);
    else if (to === "snacks_ready")
      notify(tx, ev.org_id, eventId, paidUsers, "snacks_ready", "🥘 SNACKS ARE READY!",
        `Today's dish: ${ev.dish_name}.\nYour evening snack is ready!\n📍 Location: ${ev.location}\n🕓 Time: ${time}\nCome and enjoy!\nDish is yours. ❤️`, link);
    else if (to === "cancelled") notify(tx, ev.org_id, eventId, joinedUsers, "event_cancelled", "Event cancelled", `${ev.title} has been cancelled. Contact the organizer about any refund.`, link);
  });
}

export async function setEventStatus(actor: string, eventId: string, to: EventStatus): Promise<void> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) throw new DomainError("Event not found");
  await assertManager(ev.org_id, actor);
  await transition(actor, eventId, to, { validate: true });
}

export async function setPrepStage(actor: string, eventId: string, stage: PrepStage): Promise<void> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) throw new DomainError("Event not found");
  await assertManager(ev.org_id, actor);
  if (!["collection_closed", "preparation_started", "snacks_ready"].includes(ev.status)) throw new DomainError("Close collection before updating preparation");
  if (stage === "awaiting_collection_closure") throw new DomainError("Choose a later stage");
  const status: EventStatus = { ready_to_prepare: "collection_closed", ingredients_purchased: "collection_closed", preparation_started: "preparation_started", cooking_completed: "preparation_started", snacks_ready: "snacks_ready", distribution_completed: "completed" }[stage] as EventStatus;
  if (status === ev.status) {
    await ref(C.events, eventId).update({ prep_stage: stage });
    await ref(C.activity, newId()).set({ org_id: ev.org_id, event_id: eventId, actor_id: actor, action: "event.prep_stage", details: { stage }, created_at: nowIso() });
  } else await transition(actor, eventId, status, { stage, validate: false });
}

// ------------------------------------------------------------------ participation
export async function joinEvent(uid: string, eventId: string): Promise<{ paymentId: string }> {
  const ev0 = await getById<Ev>(C.events, eventId);
  if (!ev0) throw new DomainError("Event not found");
  await assertMember(ev0.org_id, uid).catch(() => { throw new DomainError("Event not found"); });
  const me = await getById<{ full_name: string; email: string }>(C.users, uid);
  return db().runTransaction(async (tx) => {
    const evSnap = await tx.get(ref(C.events, eventId));
    const ev = { ...(evSnap.data() as Ev), id: eventId };
    const pRef = ref(C.participants, participantId(eventId, uid));
    const [pSnap, joinedSnap, paysSnap] = await Promise.all([
      tx.get(pRef),
      tx.get(db().collection(C.participants).where("event_id", "==", eventId).where("status", "==", "joined")),
      tx.get(db().collection(C.payments).where("event_id", "==", eventId)),
    ]);
    if (ev.status !== "open_for_joining") throw new DomainError("This event is not open for joining");
    if (new Date(ev.collection_deadline) < new Date()) throw new DomainError("The collection deadline has passed");
    const existing = pSnap.exists ? (pSnap.data() as Part) : null;
    if (existing?.status === "joined") throw new DomainError("You have already joined this event");
    if (ev.max_participants && joinedSnap.size >= ev.max_participants) throw new DomainError("This event is full");

    let paymentId: string;
    if (existing) {
      paymentId = existing.payment_id;
      tx.update(pRef, { status: "joined", cancelled_at: null, joined_at: nowIso() });
      const old = paysSnap.docs.find((d) => d.id === paymentId);
      if (old && ["expired", "pending"].includes(old.data().status)) tx.update(ref(C.payments, paymentId), { status: "pending", amount: ev.contribution_amount });
    } else {
      paymentId = newId();
      const taken = new Set(paysSnap.docs.map((d) => d.data().reference as string));
      const name = (me?.full_name || (me?.email ?? "").split("@")[0] || "").replace(/[^A-Za-z]/g, "").slice(0, 8).toUpperCase() || "GUEST";
      const base = `OSC-${ev.event_date.slice(0, 4)}-${ev.code.split("-")[2]}-${name}`;
      let reference = base, n = 1;
      while (taken.has(reference)) reference = `${base}-${++n}`;
      tx.set(pRef, { event_id: eventId, org_id: ev.org_id, user_id: uid, status: "joined", joined_at: nowIso(), cancelled_at: null, payment_id: paymentId });
      tx.set(ref(C.payments, paymentId), {
        org_id: ev.org_id, event_id: eventId, participant_id: pRef.id, user_id: uid, amount: ev.contribution_amount, currency: ev.currency, reference,
        status: "pending", upi_txn_ref: null, proof_path: null, provider: "manual", submitted_at: null, verified_by: null, verified_at: null,
        rejection_reason: null, is_demo: ev.is_demo, created_at: nowIso(),
      });
    }
    log(tx, ev.org_id, eventId, uid, "participant.joined");
    if (ev.organizer_id && ev.organizer_id !== uid) notify(tx, ev.org_id, eventId, [ev.organizer_id], "participant_joined", "New participant", `${me?.full_name || "Someone"} joined ${ev.dish_name}.`, `/events/${eventId}/participants`);
    return { paymentId };
  });
}

export async function joinByToken(uid: string, token: string): Promise<string> {
  const ev = (await listWhere<Ev>(C.events, ["share_token", token]))[0];
  if (!ev || ev.status === "draft") throw new DomainError("Invitation link is not valid");
  if (!(await getRole(ev.org_id, uid))) {
    if (ev.visibility !== "invite_link") throw new DomainError("This event is only open to members of the organization");
    await ref(C.memberships, membershipId(ev.org_id, uid)).set({ org_id: ev.org_id, user_id: uid, role: "participant", created_at: nowIso() });
  }
  return ev.id;
}

export async function leaveEvent(uid: string, eventId: string): Promise<void> {
  const ev = await getById<Ev>(C.events, eventId);
  const part = await getById<Part>(C.participants, participantId(eventId, uid));
  if (!ev || !part || part.status !== "joined") throw new DomainError("You have not joined this event");
  const pay = await getById<Pay>(C.payments, part.payment_id);
  if (new Date(ev.collection_deadline) < new Date() || !["open_for_joining", "collection_closing"].includes(ev.status)) throw new DomainError("The deadline has passed. Ask the organizer to remove you");
  if (pay && ["paid", "awaiting_verification"].includes(pay.status)) throw new DomainError("You have a payment on record. Ask the organizer for a refund first");
  const b = db().batch();
  b.update(ref(C.participants, part.id), { status: "cancelled", cancelled_at: nowIso() });
  if (pay) b.update(ref(C.payments, pay.id), { status: "expired" });
  log(b, ev.org_id, eventId, uid, "participant.left");
  await b.commit();
}

export async function removeParticipant(actor: string, partId: string): Promise<void> {
  const part = await getById<Part>(C.participants, partId);
  if (!part) throw new DomainError("Participant not found");
  await assertManager(part.org_id, actor);
  const pay = await getById<Pay>(C.payments, part.payment_id);
  if (pay?.status === "paid") throw new DomainError("Refund the payment before removing this participant");
  const b = db().batch();
  b.update(ref(C.participants, partId), { status: "cancelled", cancelled_at: nowIso() });
  if (pay && pay.status !== "refunded") b.update(ref(C.payments, pay.id), { status: "expired" });
  log(b, part.org_id, part.event_id, actor, "participant.removed", { participant: partId });
  await b.commit();
}

// ------------------------------------------------------------------ payments
const TXN = /^[A-Z0-9]{6,32}$/;

export async function submitPayment(uid: string, paymentId: string, txnInput: string, proofPath: string | null): Promise<{ ok: boolean; error?: string }> {
  const txn = txnInput.replace(/\s+/g, "").toUpperCase();
  const result = await db().runTransaction(async (tx) => {
    const pSnap = await tx.get(ref(C.payments, paymentId));
    const pay = pSnap.exists ? ({ ...(pSnap.data() as Payment), id: paymentId }) : null;
    if (!pay || pay.user_id !== uid) throw new DomainError("Payment not found");
    const evSnap = await tx.get(ref(C.events, pay.event_id));
    const ev = evSnap.data() as Ev;
    const lockRef = ref(C.txnLocks, `${pay.event_id}_${txn}`);
    const lock = await tx.get(lockRef);
    if (!["pending", "rejected", "failed"].includes(pay.status)) throw new DomainError("This payment can no longer be edited");
    if (!["open_for_joining", "collection_closing"].includes(ev.status)) throw new DomainError("Collection is closed. Ask the organizer to reconcile your payment");
    if (!TXN.test(txn)) throw new DomainError("Enter the UPI transaction reference (6-32 letters or digits)");
    if (proofPath && !proofPath.startsWith(`proofs/${pay.org_id}/${pay.id}/`)) throw new DomainError("Invalid proof file path");
    if (lock.exists && lock.data()?.payment_id !== pay.id) return { ok: false as const, org: pay.org_id, event: pay.event_id, pay: pay.id };
    tx.set(lockRef, { payment_id: pay.id, created_at: nowIso() });
    tx.update(ref(C.payments, pay.id), { status: "awaiting_verification", upi_txn_ref: txn, proof_path: proofPath ?? pay.proof_path ?? null, submitted_at: nowIso(), rejection_reason: null });
    log(tx, pay.org_id, pay.event_id, uid, "payment.submitted", { payment: pay.id });
    if (ev.organizer_id) notify(tx, pay.org_id, pay.event_id, [ev.organizer_id], "payment_submitted", "Payment to verify", `${pay.reference} — ${pay.currency} ${pay.amount}`, `/events/${pay.event_id}/payments`);
    return { ok: true as const };
  });
  if (!result.ok) {
    await ref(C.activity, newId()).set({ org_id: result.org, event_id: result.event, actor_id: uid, action: "payment.duplicate_attempt", details: { payment: result.pay, txn }, created_at: nowIso() });
    return { ok: false, error: "This transaction reference was already used for this event" };
  }
  return { ok: true };
}

async function loadPaymentForManager(actor: string, paymentId: string) {
  const pay = await getById<Pay>(C.payments, paymentId);
  if (!pay) throw new DomainError("Payment not found");
  await assertManager(pay.org_id, actor);
  const ev = (await getById<Ev>(C.events, pay.event_id))!;
  return { pay, ev };
}

export async function verifyPayment(actor: string, paymentId: string): Promise<void> {
  const { pay, ev } = await loadPaymentForManager(actor, paymentId);
  if (pay.user_id === actor && (await getRole(pay.org_id, actor)) !== "admin" && !(await isSuperAdmin(actor))) throw new DomainError("Ask another organizer to verify your own payment");
  if (ev.status === "cancelled") throw new DomainError("This event was cancelled");
  if (!["pending", "awaiting_verification", "rejected", "failed", "expired"].includes(pay.status)) throw new DomainError(`Payment is already ${pay.status.replaceAll("_", " ")}`);
  const b = db().batch();
  b.update(ref(C.payments, paymentId), { status: "paid", verified_by: actor, verified_at: nowIso(), rejection_reason: null });
  log(b, pay.org_id, pay.event_id, actor, "payment.verified", { payment: paymentId });
  notify(b, pay.org_id, pay.event_id, [pay.user_id], "payment_verified", "Payment confirmed", `Your ${pay.currency} ${pay.amount} for ${ev.dish_name} is confirmed. See you at ${ev.location}.`, `/pay/${paymentId}`);
  await b.commit();
}

export async function rejectPayment(actor: string, paymentId: string, reason: string): Promise<void> {
  const { pay } = await loadPaymentForManager(actor, paymentId);
  if (!["awaiting_verification", "pending"].includes(pay.status)) throw new DomainError("Only unverified payments can be rejected");
  if (reason.trim().length < 3) throw new DomainError("Give a short reason");
  const b = db().batch();
  b.update(ref(C.payments, paymentId), { status: "rejected", rejection_reason: reason.trim(), upi_txn_ref: null });
  if (pay.upi_txn_ref) b.delete(ref(C.txnLocks, `${pay.event_id}_${pay.upi_txn_ref}`)); // the reference becomes usable again
  log(b, pay.org_id, pay.event_id, actor, "payment.rejected", { payment: paymentId, reason });
  notify(b, pay.org_id, pay.event_id, [pay.user_id], "payment_rejected", "Payment rejected", `${reason.trim()} — resubmit your transaction reference from the payment page.`, `/pay/${paymentId}`);
  await b.commit();
}

export async function refundPayment(actor: string, paymentId: string): Promise<void> {
  const { pay } = await loadPaymentForManager(actor, paymentId);
  if (pay.status !== "paid") throw new DomainError("Only paid payments can be marked refunded");
  const b = db().batch();
  b.update(ref(C.payments, paymentId), { status: "refunded" });
  log(b, pay.org_id, pay.event_id, actor, "payment.refunded", { payment: paymentId });
  await b.commit();
}

/** Called only by the signed webhook route. Idempotent on the provider's event id. */
export async function applyProviderPayment(eventId: string, reference: string, amount: number, currency: string, provider: string, txnRaw: string): Promise<{ ok: boolean; error?: string; duplicate?: boolean }> {
  const txn = txnRaw.toUpperCase();
  const pay = (await listWhere<Payment>(C.payments, ["reference", reference]))[0];
  if (!pay) return { ok: false, error: "unknown_reference" };
  if (pay.status === "paid") return { ok: true, duplicate: true };
  if (Number(pay.amount) !== Number(amount) || pay.currency !== currency.toUpperCase()) {
    await ref(C.payments, pay.id).update({ status: "failed", rejection_reason: "Amount or currency mismatch" });
    return { ok: false, error: "amount_mismatch" };
  }
  return db().runTransaction(async (tx) => {
    const lockRef = ref(C.txnLocks, `${pay.event_id}_${txn}`);
    const lock = await tx.get(lockRef);
    if (lock.exists && lock.data()?.payment_id !== pay.id) return { ok: false, error: "duplicate_transaction" };
    tx.set(lockRef, { payment_id: pay.id, created_at: nowIso() });
    tx.update(ref(C.payments, pay.id), { status: "paid", upi_txn_ref: txn, provider, verified_at: nowIso(), verified_by: null });
    log(tx, pay.org_id, pay.event_id, null, "payment.verified_by_provider", { payment: pay.id, provider, webhook_event: eventId });
    notify(tx, pay.org_id, pay.event_id, [pay.user_id], "payment_verified", "Payment confirmed", `Your payment ${pay.reference} was confirmed.`, `/pay/${pay.id}`);
    return { ok: true };
  });
}

export async function sendDeadlineReminders(): Promise<number> {
  let total = 0;
  const open = await listWhere<Ev>(C.events, ["status", "open_for_joining"]);
  const now = Date.now();
  for (const ev of open) {
    const d = new Date(ev.collection_deadline).getTime();
    if (d < now || d > now + 3600_000) continue;
    const logs = await listWhere<{ action: string }>(C.activity, ["event_id", ev.id], ["action", "reminder.deadline"]);
    if (logs.length) continue;
    const pays = await listWhere<Payment>(C.payments, ["event_id", ev.id]);
    const users = pays.filter((p) => ["pending", "rejected"].includes(p.status)).map((p) => p.user_id);
    const b = db().batch();
    notify(b, ev.org_id, ev.id, users, "deadline_approaching", "Payment deadline soon", `Pay for ${ev.dish_name} before the collection closes.`, `/events/${ev.id}`);
    log(b, ev.org_id, ev.id, null, "reminder.deadline");
    await b.commit();
    total += uniq(users).length;
  }
  return total;
}

// ------------------------------------------------------------------ public invitation card
export async function getPublicEvent(token: string) {
  const ev = (await listWhere<Ev>(C.events, ["share_token", token]))[0];
  if (!ev || ev.status === "draft") return null;
  const org = await getById<{ name: string; timezone: string }>(C.orgs, ev.org_id);
  return {
    id: ev.id, title: ev.title, dish_name: ev.dish_name, dish_description: ev.dish_description, dish_photo_path: ev.dish_photo_path, event_date: ev.event_date,
    contribution_amount: ev.contribution_amount, currency: ev.currency, collection_deadline: ev.collection_deadline, serving_time: ev.serving_time,
    location: ev.location, status: ev.status, org_name: org?.name ?? "", visibility: ev.visibility, timezone: org?.timezone ?? "Asia/Kolkata",
  };
}
