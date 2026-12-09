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
export async function assertManagerInTransaction(tx: FirebaseFirestore.Transaction, orgId: string, actor: string): Promise<OrgRole | "super"> {
  const member = await tx.get(ref(C.memberships, membershipId(orgId, actor)));
  const role = member.exists ? (member.data() as Membership).role : null;
  if (role === "admin" || role === "organizer") return role;
  const user = await tx.get(ref(C.users, actor));
  if ((user.data() as { is_super_admin?: boolean } | undefined)?.is_super_admin) return "super";
  throw new DomainError("Not allowed");
}
async function validatePaymentEventInTransaction(tx: FirebaseFirestore.Transaction, payment: Pay): Promise<Ev> {
  const snap = await tx.get(ref(C.events, payment.event_id));
  if (!snap.exists) throw new DomainError("Payment event not found");
  const event = { ...(snap.data() as Ev), id: payment.event_id };
  if (event.org_id !== payment.org_id) throw new DomainError("Payment is not associated with this organization event");
  return event;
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
  batch.set(ref(C.orgAdminGuards, id), { org_id: id, revision: 0, updated_at: t });
  batch.set(ref(C.paymentSettings, id), { org_id: id, upi_id: null, payee_name: null, qr_image_path: null, instructions: null, preferred_method: "manual" });
  log(batch, id, null, uid, "organization.created", { name: clean });
  await batch.commit();
  return id;
}

export async function updateOrganizationTimezone(actor: string, orgId: string, timezone: string): Promise<void> {
  await db().runTransaction(async (tx) => {
    await assertOrganizationAdmin(tx, orgId, actor);
    const orgRef = ref(C.orgs, orgId);
    const snap = await tx.get(orgRef);
    if (!snap.exists) throw new DomainError("Organization not found");
    tx.update(orgRef, { timezone });
    log(tx, orgId, null, actor, "organization.timezone_changed", { timezone });
  });
}

export async function createInvitation(actor: string, orgId: string, email: string | undefined, role: OrgRole): Promise<string> {
  const token = randomBytes(24).toString("base64url");
  await db().runTransaction(async (tx) => {
    const actorRole = await assertManagerInTransaction(tx, orgId, actor);
    if (role !== "participant" && actorRole !== "admin" && actorRole !== "super") throw new DomainError("Not allowed");
    const id = newId();
    tx.set(ref(C.invitations, id), {
      org_id: orgId, email: email?.toLowerCase() ?? null, role, token_hash: sha256(token),
      expires_at: new Date(Date.now() + 7 * 86400000).toISOString(), accepted_at: null, created_by: actor, created_at: nowIso(),
    });
    log(tx, orgId, null, actor, "invitation.created", { invitation: id, role });
  });
  return token; // shown once; only the hash is stored
}

async function assertOrganizationAdmin(tx: FirebaseFirestore.Transaction, orgId: string, actor: string) {
  const role = await assertManagerInTransaction(tx, orgId, actor);
  if (role !== "admin" && role !== "super") throw new DomainError("Not allowed");
}

async function assertAnotherAdminRemains(tx: FirebaseFirestore.Transaction, orgId: string, targetUid: string) {
  const admins = await tx.get(db().collection(C.memberships).where("org_id", "==", orgId));
  const adminCount = admins.docs.filter((d) => d.data().role === "admin").length;
  if (adminCount <= 1 && admins.docs.some((d) => d.data().user_id === targetUid && d.data().role === "admin")) {
    throw new DomainError("The organization must keep at least one admin");
  }
}

async function readAdminGuard(tx: FirebaseFirestore.Transaction, orgId: string) {
  return tx.get(ref(C.orgAdminGuards, orgId));
}

function bumpAdminGuard(tx: FirebaseFirestore.Transaction, orgId: string, snap: FirebaseFirestore.DocumentSnapshot) {
  const revision = (snap.data()?.revision as number | undefined) ?? 0;
  tx.set(ref(C.orgAdminGuards, orgId), { org_id: orgId, revision: revision + 1, updated_at: nowIso() });
}

export async function changeMemberRole(actor: string, orgId: string, targetUid: string, role: OrgRole): Promise<void> {
  await db().runTransaction(async (tx) => {
    await assertOrganizationAdmin(tx, orgId, actor);
    const targetRef = ref(C.memberships, membershipId(orgId, targetUid));
    const snap = await tx.get(targetRef);
    if (!snap.exists || (snap.data() as Membership).org_id !== orgId) throw new DomainError("Member not found in this organization");
    const previous = (snap.data() as Membership).role;
    if (previous === role) return;
    const guardSnap = previous === "admin" || role === "admin" ? await readAdminGuard(tx, orgId) : null;
    if (previous === "admin" && role !== "admin") await assertAnotherAdminRemains(tx, orgId, targetUid);
    tx.update(targetRef, { role });
    if (guardSnap) bumpAdminGuard(tx, orgId, guardSnap);
    log(tx, orgId, null, actor, "member.role_changed", { member: targetUid, from: previous, to: role });
  });
}

export async function removeOrganizationMember(actor: string, orgId: string, targetUid: string): Promise<void> {
  await db().runTransaction(async (tx) => {
    await assertOrganizationAdmin(tx, orgId, actor);
    const targetRef = ref(C.memberships, membershipId(orgId, targetUid));
    const snap = await tx.get(targetRef);
    if (!snap.exists || (snap.data() as Membership).org_id !== orgId) throw new DomainError("Member not found in this organization");
    const targetRole = (snap.data() as Membership).role;
    const guardSnap = targetRole === "admin" ? await readAdminGuard(tx, orgId) : null;
    if (targetRole === "admin") await assertAnotherAdminRemains(tx, orgId, targetUid);
    tx.delete(targetRef);
    if (guardSnap) bumpAdminGuard(tx, orgId, guardSnap);
    log(tx, orgId, null, actor, "member.removed", { member: targetUid, role: targetRole, self_removal: targetUid === actor });
  });
}

export async function revokeOrganizationInvitation(actor: string, orgId: string, invitationId: string): Promise<void> {
  await db().runTransaction(async (tx) => {
    await assertManagerInTransaction(tx, orgId, actor);
    const inviteRef = ref(C.invitations, invitationId);
    const snap = await tx.get(inviteRef);
    if (!snap.exists || (snap.data() as { org_id?: string }).org_id !== orgId) throw new DomainError("Invitation not found");
    tx.delete(inviteRef);
    log(tx, orgId, null, actor, "invitation.revoked", { invitation: invitationId });
  });
}

export async function acceptInvitation(uid: string, token: string): Promise<string> {
  return db().runTransaction(async (tx) => {
    const found = await tx.get(db().collection(C.invitations).where("token_hash", "==", sha256(token)));
    const doc = found.docs[0];
    if (!doc) throw new DomainError("This invitation is invalid or has expired");
    const inv = { ...(doc.data() as { org_id: string; email: string | null; role: OrgRole; expires_at: string; accepted_at: string | null }), id: doc.id };
    if (inv.accepted_at || new Date(inv.expires_at) < new Date()) throw new DomainError("This invitation is invalid or has expired");
    const userSnap = await tx.get(ref(C.users, uid));
    const me = userSnap.data() as { email?: string } | undefined;
    if (inv.email && inv.email.toLowerCase() !== (me?.email ?? "").toLowerCase()) throw new DomainError("This invitation was sent to a different email address");
    const mRef = ref(C.memberships, membershipId(inv.org_id, uid));
    const mSnap = await tx.get(mRef);
    const guardRef = inv.role === "admin" ? ref(C.orgAdminGuards, inv.org_id) : null;
    const guardSnap = guardRef ? await tx.get(guardRef) : null;
    if (!mSnap.exists) tx.set(mRef, { org_id: inv.org_id, user_id: uid, role: inv.role, created_at: nowIso() });
    tx.update(ref(C.invitations, inv.id), { accepted_at: nowIso(), accepted_by: uid });
    log(tx, inv.org_id, null, uid, "member.joined", { role: inv.role });
    if (guardRef && guardSnap) tx.set(guardRef, { org_id: inv.org_id, revision: ((guardSnap.data() as { revision?: number } | undefined)?.revision ?? 0) + 1, updated_at: nowIso() });
    return inv.org_id;
  });
}

// ------------------------------------------------------------------ events
export type EventRow = Omit<Ev, "id" | "org_id" | "code" | "status" | "prep_stage" | "complimentary_portions" | "share_token" | "is_demo" | "created_at" | "dish_photo_path">;

export async function createEvent(actor: string, orgId: string, row: EventRow, photoPath?: string | null): Promise<string> {
  const id = newId();
  const year = row.event_date.slice(0, 4);
  await db().runTransaction(async (tx) => {
    await assertManagerInTransaction(tx, orgId, actor);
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
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref(C.events, eventId));
    if (!snap.exists) throw new DomainError("Event not found");
    const ev = snap.data() as Ev;
    await assertManagerInTransaction(tx, ev.org_id, actor);
    tx.update(ref(C.events, eventId), row);
    log(tx, ev.org_id, eventId, actor, "event.updated", { fields: Object.keys(row).filter((k) => k !== "dish_photo_path") });
  });
}

export async function deleteDraftEvent(actor: string, eventId: string): Promise<void> {
  await db().runTransaction(async (tx) => {
    const eventRef = ref(C.events, eventId);
    const snap = await tx.get(eventRef);
    if (!snap.exists) throw new DomainError("Event not found");
    const ev = snap.data() as Ev;
    await assertManagerInTransaction(tx, ev.org_id, actor);
    if (ev.status !== "draft") throw new DomainError("Only drafts can be deleted");
    tx.delete(eventRef);
    log(tx, ev.org_id, eventId, actor, "event.draft_deleted", { event: eventId });
  });
}

export async function setComplimentary(actor: string, eventId: string, n: number): Promise<void> {
  await db().runTransaction(async (tx) => {
    const eventRef = ref(C.events, eventId);
    const snap = await tx.get(eventRef);
    if (!snap.exists) throw new DomainError("Event not found");
    const ev = snap.data() as Ev;
    await assertManagerInTransaction(tx, ev.org_id, actor);
    const portions = Math.max(0, Math.min(500, Math.floor(n) || 0));
    tx.update(eventRef, { complimentary_portions: portions });
    log(tx, ev.org_id, eventId, actor, "event.complimentary_portions", { portions });
  });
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

async function transition(actor: string, eventId: string, to: EventStatus, opts: { stage?: PrepStage; validate: boolean; prepStageChange?: boolean }): Promise<void> {
  await db().runTransaction(async (tx) => {
    const evSnap = await tx.get(ref(C.events, eventId));
    if (!evSnap.exists) throw new DomainError("Event not found");
    const ev = { ...(evSnap.data() as Ev), id: eventId };
    await assertManagerInTransaction(tx, ev.org_id, actor);
    if (opts.prepStageChange && !["collection_closed", "preparation_started", "snacks_ready"].includes(ev.status)) throw new DomainError("Close collection before updating preparation");
    if (opts.prepStageChange && (!opts.stage || opts.stage === "awaiting_collection_closure")) throw new DomainError("Choose a later stage");
    if (opts.prepStageChange && to === ev.status) {
      tx.update(ref(C.events, eventId), { prep_stage: opts.stage });
      log(tx, ev.org_id, eventId, actor, "event.prep_stage", { stage: opts.stage });
      return;
    }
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
      for (const p of pays) if (p.status === "pending") { assertPaymentTransition(p.status, "expired"); tx.update(ref(C.payments, p.id), { status: "expired" }); }
    } else if (to === "open_for_joining" && ["collection_closed", "collection_closing"].includes(ev.status)) {
      const joined = new Set(parts.filter((p) => p.status === "joined").map((p) => p.id));
      for (const p of pays) if (p.status === "expired" && joined.has(p.participant_id)) { assertPaymentTransition(p.status, "pending"); tx.update(ref(C.payments, p.id), { status: "pending" }); }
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
  await transition(actor, eventId, to, { validate: true });
}

export async function setPrepStage(actor: string, eventId: string, stage: PrepStage): Promise<void> {
  const status: EventStatus = { ready_to_prepare: "collection_closed", ingredients_purchased: "collection_closed", preparation_started: "preparation_started", cooking_completed: "preparation_started", snacks_ready: "snacks_ready", distribution_completed: "completed" }[stage as Exclude<PrepStage, "awaiting_collection_closure">] as EventStatus;
  if (!status) throw new DomainError("Choose a later stage");
  await transition(actor, eventId, status, { stage, validate: true, prepStageChange: true });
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
    const memberRef = ref(C.memberships, membershipId(ev.org_id, uid));
    const [memberSnap, userSnap, pSnap, joinedSnap, paysSnap] = await Promise.all([
      tx.get(memberRef), tx.get(ref(C.users, uid)),
      tx.get(pRef),
      tx.get(db().collection(C.participants).where("event_id", "==", eventId).where("status", "==", "joined")),
      tx.get(db().collection(C.payments).where("event_id", "==", eventId)),
    ]);
    if (!memberSnap.exists && !(userSnap.data() as { is_super_admin?: boolean } | undefined)?.is_super_admin) throw new DomainError("Event not found");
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
      if (old && ["expired", "pending"].includes(old.data().status)) {
        if (old.data().status === "expired") assertPaymentTransition("expired", "pending");
        // The amount is a snapshot of the contribution when this payment was first created.
        tx.update(ref(C.payments, paymentId), { status: "pending" });
      }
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
        status: "pending", upi_txn_ref: null, proof_path: null,
        provider: ev.payment_method === "automated" ? (process.env.PAYMENT_PROVIDER || "generic-hmac") : "manual",
        provider_transaction_id: null, verification_source: null, submitted_at: null, verified_by: null, verified_at: null,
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
  if (pay) { assertPaymentTransition(pay.status, "expired"); b.update(ref(C.payments, pay.id), { status: "expired" }); }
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
  if (pay && pay.status !== "refunded") { assertPaymentTransition(pay.status, "expired"); b.update(ref(C.payments, pay.id), { status: "expired" }); }
  log(b, part.org_id, part.event_id, actor, "participant.removed", { participant: partId });
  await b.commit();
}

// ------------------------------------------------------------------ payments
const TXN = /^[A-Z0-9]{6,32}$/;

const PAYMENT_TRANSITIONS: Record<string, readonly string[]> = {
  pending: ["processing", "awaiting_verification", "paid", "failed", "expired", "cancelled"],
  processing: ["paid", "failed", "expired", "cancelled"],
  awaiting_verification: ["paid", "rejected", "expired", "cancelled"],
  rejected: ["awaiting_verification", "paid", "expired", "cancelled"],
  failed: ["pending", "processing", "awaiting_verification", "paid", "expired", "cancelled"],
  expired: ["pending", "cancelled"],
  cancelled: [], paid: ["refunded"], refunded: [],
};

function assertPaymentTransition(from: string, to: string) {
  if (!PAYMENT_TRANSITIONS[from]?.includes(to)) throw new DomainError(`Payment cannot move from ${from} to ${to}`);
}
function assertValidPaymentValue(payment: Pay) {
  if (!Number.isFinite(Number(payment.amount)) || Number(payment.amount) <= 0 || !/^[A-Z]{3}$/.test(payment.currency)) {
    throw new DomainError("Payment amount or currency is invalid");
  }
}

const providerTxnLockId = (provider: string, transactionId: string) => `provider_${sha256(`${provider}:${transactionId}`)}`;
const webhookDocId = (provider: string, eventId: string) => `wh_${sha256(`${provider}:${eventId}`)}`;
const WEBHOOK_LEASE_MS = 5 * 60_000;

export type WebhookClaim = "claimed" | "processed" | "busy" | "conflict";

/** Stores only the normalized, verified event. Raw request bodies and signatures are never persisted. */
export async function claimProviderWebhook(provider: string, event: { id: string; type: string; reference: string; amount: number; currency: string; transaction_id: string }, paymentId: string | null): Promise<WebhookClaim> {
  const id = webhookDocId(provider, event.id);
  const r = ref(C.webhookEvents, id);
  const now = Date.now();
  const fingerprint = sha256(JSON.stringify(event));
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(r);
    if (!snap.exists) {
      const legacyId = `${provider}_${event.id}`;
      const legacySnap = !event.id.includes("/") && legacyId !== id ? await tx.get(ref(C.webhookEvents, legacyId)) : null;
      const legacy = legacySnap?.exists ? legacySnap.data() as { outcome?: string; received_at?: string; attempt_count?: number } : null;
      if (legacy?.outcome === "applied") {
        tx.set(r, {
          provider, provider_event_id: event.id, event_type: event.type, payment_id: paymentId,
          received_at: legacy.received_at ?? new Date(now).toISOString(), processing_status: "processed",
          attempt_count: legacy.attempt_count ?? 1, last_attempt_at: legacy.received_at ?? new Date(now).toISOString(),
          processed_at: new Date(now).toISOString(), error_details: null, event_data: event,
          event_fingerprint: fingerprint, lease_until: null,
        });
        return "processed";
      }
      tx.set(r, {
        provider, provider_event_id: event.id, event_type: event.type, payment_id: paymentId,
        received_at: legacy?.received_at ?? new Date(now).toISOString(), processing_status: "processing", attempt_count: 1,
        last_attempt_at: new Date(now).toISOString(), processed_at: null, error_details: null,
        event_data: event, event_fingerprint: fingerprint, lease_until: new Date(now + WEBHOOK_LEASE_MS).toISOString(),
      });
      return "claimed";
    }
    const old = snap.data() as { processing_status?: string; event_fingerprint?: string; attempt_count?: number; lease_until?: string };
    if (old.event_fingerprint !== fingerprint) return "conflict";
    if (old.processing_status === "processed") return "processed";
    if (old.processing_status === "processing" && old.lease_until && Date.parse(old.lease_until) > now) return "busy";
    tx.update(r, {
      payment_id: paymentId, processing_status: "processing", attempt_count: (old.attempt_count ?? 0) + 1,
      last_attempt_at: new Date(now).toISOString(), processed_at: null, error_details: null,
      lease_until: new Date(now + WEBHOOK_LEASE_MS).toISOString(),
    });
    return "claimed";
  });
}

export async function finishProviderWebhook(provider: string, eventId: string, result: { ok: true } | { ok: false; error: string }): Promise<void> {
  const r = ref(C.webhookEvents, webhookDocId(provider, eventId));
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(r);
    if (!snap.exists || (snap.data() as { processing_status?: string }).processing_status !== "processing") throw new DomainError("Webhook claim was lost");
    tx.update(r, {
      processing_status: result.ok ? "processed" : "failed", processed_at: result.ok ? nowIso() : null,
      error_details: result.ok ? null : { code: result.error }, lease_until: null,
    });
  });
}

export async function bindProviderWebhookPayment(provider: string, eventId: string, paymentId: string | null): Promise<void> {
  const r = ref(C.webhookEvents, webhookDocId(provider, eventId));
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(r);
    if (!snap.exists || (snap.data() as { processing_status?: string }).processing_status !== "processing") throw new DomainError("Webhook claim was lost");
    tx.update(r, { payment_id: paymentId });
  });
}

export async function findProviderPayment(reference: string, provider: string): Promise<string | null> {
  const matches = await listWhere<Pay>(C.payments, ["reference", reference]);
  if (matches.length !== 1) return null;
  const payment = matches[0];
  const event = await getById<Ev>(C.events, payment.event_id);
  if (!event || event.id !== payment.event_id || event.org_id !== payment.org_id || event.payment_method !== "automated") return null;
  if (payment.provider === provider) return payment.id;
  // Older automated payment records were incorrectly initialized as "manual". Repair only
  // unsettled records after validating their event and organization association.
  if (payment.provider && payment.provider !== "manual") return null;
  if (!["pending", "processing", "failed", "awaiting_verification"].includes(payment.status)) return null;
  await db().runTransaction(async (tx) => {
    const pRef = ref(C.payments, payment.id);
    const pSnap = await tx.get(pRef);
    const eSnap = await tx.get(ref(C.events, event.id));
    if (!pSnap.exists || !eSnap.exists) return;
    const current = pSnap.data() as Pay;
    const currentEvent = eSnap.data() as Ev;
    if (current.reference === reference && current.org_id === currentEvent.org_id && current.event_id === event.id && currentEvent.payment_method === "automated" && (!current.provider || current.provider === "manual") && ["pending", "processing", "failed", "awaiting_verification"].includes(current.status)) {
      tx.update(pRef, { provider });
    }
  });
  const refreshed = await getById<Pay>(C.payments, payment.id);
  return refreshed?.provider === provider ? payment.id : null;
}

export async function submitPayment(uid: string, paymentId: string, txnInput: string, proofPath: string | null): Promise<{ ok: boolean; error?: string }> {
  const txn = txnInput.replace(/\s+/g, "").toUpperCase();
  const result = await db().runTransaction(async (tx) => {
    const pSnap = await tx.get(ref(C.payments, paymentId));
    const pay = pSnap.exists ? ({ ...(pSnap.data() as Payment), id: paymentId }) : null;
    if (!pay || pay.user_id !== uid) throw new DomainError("Payment not found");
    assertValidPaymentValue(pay);
    const evSnap = await tx.get(ref(C.events, pay.event_id));
    if (!evSnap.exists) throw new DomainError("Payment event not found");
    const ev = { ...(evSnap.data() as Ev), id: pay.event_id };
    if (ev.org_id !== pay.org_id || ev.id !== pay.event_id) throw new DomainError("Payment is not associated with a valid event");
    if (ev.payment_method !== "manual") throw new DomainError("This payment is confirmed by the provider");
    if (pay.provider && pay.provider !== "manual") throw new DomainError("Payment provider does not match this event");
    const lockRef = ref(C.txnLocks, `manual_${pay.event_id}_${sha256(txn)}`);
    const lock = await tx.get(lockRef);
    if (!["pending", "rejected", "failed"].includes(pay.status)) throw new DomainError("This payment can no longer be edited");
    if (!["open_for_joining", "collection_closing"].includes(ev.status)) throw new DomainError("Collection is closed. Ask the organizer to reconcile your payment");
    if (!TXN.test(txn)) throw new DomainError("Enter the UPI transaction reference (6-32 letters or digits)");
    if (proofPath && !proofPath.startsWith(`proofs/${pay.org_id}/${pay.id}/`)) throw new DomainError("Invalid proof file path");
    if (lock.exists && lock.data()?.payment_id !== pay.id) return { ok: false as const, org: pay.org_id, event: pay.event_id, pay: pay.id };
    tx.set(lockRef, { payment_id: pay.id, created_at: nowIso() });
    assertPaymentTransition(pay.status, "awaiting_verification");
    tx.update(ref(C.payments, pay.id), { status: "awaiting_verification", upi_txn_ref: txn, proof_path: proofPath ?? pay.proof_path ?? null, submitted_at: nowIso(), rejection_reason: null, verification_source: null });
    log(tx, pay.org_id, pay.event_id, uid, "payment.submitted", { payment: pay.id });
    if (ev.organizer_id) notify(tx, pay.org_id, pay.event_id, [ev.organizer_id], "payment_submitted", "Payment to verify", `${pay.reference} — ${pay.currency} ${pay.amount}`, `/events/${pay.event_id}/payments`);
    return { ok: true as const };
  });
  if (!result.ok) {
    await ref(C.activity, newId()).set({ org_id: result.org, event_id: result.event, actor_id: uid, action: "payment.duplicate_attempt", details: { payment: result.pay }, created_at: nowIso() });
    return { ok: false, error: "This transaction reference was already used for this event" };
  }
  return { ok: true };
}

async function loadPaymentForManager(actor: string, paymentId: string) {
  const pay = await getById<Pay>(C.payments, paymentId);
  if (!pay) throw new DomainError("Payment not found");
  await assertManager(pay.org_id, actor);
  const ev = await getById<Ev>(C.events, pay.event_id);
  if (!ev || ev.org_id !== pay.org_id || ev.id !== pay.event_id) throw new DomainError("Payment is not associated with a valid event");
  return { pay, ev };
}

export async function verifyPayment(actor: string, paymentId: string): Promise<void> {
  const { pay, ev } = await loadPaymentForManager(actor, paymentId);
  if (ev.payment_method !== "manual") throw new DomainError("Automated payments can only be confirmed by the provider");
  await db().runTransaction(async (tx) => {
    const actorRole = await assertManagerInTransaction(tx, pay.org_id, actor);
    if (pay.user_id === actor && actorRole !== "admin" && actorRole !== "super") throw new DomainError("Ask another organizer to verify your own payment");
    const snap = await tx.get(ref(C.payments, paymentId));
    if (!snap.exists) throw new DomainError("Payment not found");
    const current = { ...(snap.data() as Pay), id: paymentId };
    assertValidPaymentValue(current);
    const latestEvent = await validatePaymentEventInTransaction(tx, current);
    if (latestEvent.payment_method !== "manual") throw new DomainError("Automated payments can only be confirmed by the provider");
    if (current.org_id !== pay.org_id || current.event_id !== ev.id || current.amount !== pay.amount || current.currency !== pay.currency) throw new DomainError("Payment details changed; reload and try again");
    if (current.status === "paid") throw new DomainError("Payment is already paid");
    assertPaymentTransition(current.status, "paid");
    tx.update(ref(C.payments, paymentId), { status: "paid", verified_by: actor, verified_at: nowIso(), rejection_reason: null, verification_source: "manual", provider_transaction_id: null });
    log(tx, pay.org_id, pay.event_id, actor, "payment.verified_manually", { payment: paymentId, source: "manual" });
    notify(tx, pay.org_id, pay.event_id, [pay.user_id], "payment_verified", "Payment confirmed", `Your ${pay.currency} ${pay.amount} for ${ev.dish_name} is confirmed. See you at ${ev.location}.`, `/pay/${paymentId}`);
  });
}

export async function rejectPayment(actor: string, paymentId: string, reason: string): Promise<void> {
  const { pay, ev } = await loadPaymentForManager(actor, paymentId);
  if (ev.payment_method !== "manual") throw new DomainError("Automated payments cannot be rejected manually");
  if (reason.trim().length < 3) throw new DomainError("Give a short reason");
  await db().runTransaction(async (tx) => {
    await assertManagerInTransaction(tx, pay.org_id, actor);
    const snap = await tx.get(ref(C.payments, paymentId));
    if (!snap.exists) throw new DomainError("Payment not found");
    const current = { ...(snap.data() as Pay), id: paymentId };
    assertValidPaymentValue(current);
    const latestEvent = await validatePaymentEventInTransaction(tx, current);
    if (latestEvent.payment_method !== "manual") throw new DomainError("Automated payments cannot be rejected manually");
    if (current.org_id !== pay.org_id || current.event_id !== ev.id) throw new DomainError("Payment is not associated with this organization event");
    assertPaymentTransition(current.status, "rejected");
    tx.update(ref(C.payments, paymentId), { status: "rejected", rejection_reason: reason.trim(), upi_txn_ref: null, verification_source: null });
    if (current.upi_txn_ref) tx.delete(ref(C.txnLocks, `manual_${current.event_id}_${sha256(current.upi_txn_ref)}`));
    log(tx, pay.org_id, pay.event_id, actor, "payment.rejected", { payment: paymentId });
    notify(tx, pay.org_id, pay.event_id, [pay.user_id], "payment_rejected", "Payment rejected", `${reason.trim()} — resubmit your transaction reference from the payment page.`, `/pay/${paymentId}`);
  });
}

export async function refundPayment(actor: string, paymentId: string): Promise<void> {
  const { pay } = await loadPaymentForManager(actor, paymentId);
  await db().runTransaction(async (tx) => {
    await assertManagerInTransaction(tx, pay.org_id, actor);
    const snap = await tx.get(ref(C.payments, paymentId));
    if (!snap.exists) throw new DomainError("Payment not found");
    const current = { ...(snap.data() as Pay), id: paymentId };
    assertValidPaymentValue(current);
    await validatePaymentEventInTransaction(tx, current);
    if (current.org_id !== pay.org_id || current.event_id !== pay.event_id) throw new DomainError("Payment is not associated with this organization event");
    if (current.status !== "paid") throw new DomainError("Only paid payments can be marked refunded");
    assertPaymentTransition(current.status, "refunded");
    tx.update(ref(C.payments, paymentId), { status: "refunded" });
    log(tx, pay.org_id, pay.event_id, actor, "payment.refunded_manually", { payment: paymentId, source: "manual" });
  });
}

/** Called only by the signed webhook route. Idempotent on the provider's event id. */
export async function applyProviderPayment(eventId: string, paymentId: string | null, reference: string, amount: number, currency: string, provider: string, txnRaw: string): Promise<{ ok: boolean; error?: string; duplicate?: boolean }> {
  if (!paymentId) return { ok: false, error: "unknown_reference" };
  const txn = txnRaw.trim().toUpperCase();
  if (!Number.isFinite(amount) || amount <= 0 || !/^[A-Z0-9]{6,64}$/i.test(txn) || !/^[A-Z]{3}$/i.test(currency)) return { ok: false, error: "invalid_payment_data" };
  return db().runTransaction(async (tx) => {
    const pRef = ref(C.payments, paymentId);
    const pSnap = await tx.get(pRef);
    if (!pSnap.exists) return { ok: false, error: "unknown_reference" };
    const pay = { ...(pSnap.data() as Pay), id: paymentId };
    try { assertValidPaymentValue(pay); } catch { return { ok: false, error: "invalid_payment_data" }; }
    if (pay.reference !== reference) return { ok: false, error: "payment_reference_mismatch" };
    const eSnap = await tx.get(ref(C.events, pay.event_id));
    if (!eSnap.exists) return { ok: false, error: "event_not_found" };
    const ev = { ...(eSnap.data() as Ev), id: pay.event_id };
    if (ev.org_id !== pay.org_id) return { ok: false, error: "organization_mismatch" };
    if (ev.payment_method !== "automated" || pay.provider !== provider) return { ok: false, error: "provider_mismatch" };
    if (Number(pay.amount) !== amount) return { ok: false, error: "amount_mismatch" };
    if (pay.currency.toUpperCase() !== currency.toUpperCase()) return { ok: false, error: "currency_mismatch" };
    if (pay.status === "paid" && pay.provider === provider && (pay.provider_transaction_id === txn || (!pay.provider_transaction_id && pay.upi_txn_ref?.toUpperCase() === txn))) return { ok: true, duplicate: true };
    if (!PAYMENT_TRANSITIONS[pay.status]?.includes("paid")) return { ok: false, error: `invalid_state_${pay.status}` };
    const lockRef = ref(C.txnLocks, providerTxnLockId(provider, txn));
    const lock = await tx.get(lockRef);
    if (lock.exists && lock.data()?.payment_id !== pay.id) return { ok: false, error: "duplicate_transaction" };
    assertPaymentTransition(pay.status, "paid");
    tx.set(lockRef, { payment_id: pay.id, org_id: pay.org_id, event_id: pay.event_id, provider, created_at: nowIso() });
    tx.update(pRef, { status: "paid", upi_txn_ref: null, provider_transaction_id: txn, verification_source: "provider", verified_at: nowIso(), verified_by: null, rejection_reason: null });
    log(tx, pay.org_id, pay.event_id, null, "payment.verified_by_provider", { payment: pay.id, provider, webhook_event: eventId, source: "provider" });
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
  if (!ev || ev.status === "draft" || ev.visibility !== "invite_link") return null;
  const org = await getById<{ name: string; timezone: string }>(C.orgs, ev.org_id);
  return {
    id: ev.id, org_id: ev.org_id, title: ev.title, dish_name: ev.dish_name, dish_description: ev.dish_description, dish_photo_path: ev.dish_photo_path, event_date: ev.event_date,
    contribution_amount: ev.contribution_amount, currency: ev.currency, collection_deadline: ev.collection_deadline, serving_time: ev.serving_time,
    location: ev.location, status: ev.status, org_name: org?.name ?? "", visibility: ev.visibility, timezone: org?.timezone ?? "Asia/Kolkata",
  };
}
