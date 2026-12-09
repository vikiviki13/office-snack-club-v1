import "server-only";
import { randomBytes } from "crypto";
import {
  C,
  DomainError,
  commitInChunks,
  db,
  getById,
  listWhere,
  membershipId,
  newId,
  nowIso,
  participantId,
  sha256,
  type BatchOp,
} from "./core";
import {
  defaultPrepStage,
  isPreparationUnlockedStatus,
  isRegistrationOpenStatus,
  validateTransition,
} from "@/lib/events/lifecycle";
import { formatTime } from "@/lib/utils/format";
import { computeShortage, scaleQuantity } from "@/lib/food/units";
import { computeEventSettlement, fromMinor, toMinor } from "@/lib/stats";
import { can, canApproveWithHierarchy, type Capability } from "@/lib/permissions";
import type {
  ApprovalHierarchyConfig,
  AttendanceRecord,
  AttendanceStatus,
  DietaryPreference,
  DistributionStatus,
  EventDefaultsConfig,
  EventSettlement,
  EventStatus,
  EventTemplate,
  Expense,
  ExpenseApprovalStatus,
  ExpenseHistoryEntry,
  ExpensePaymentStatus,
  IngredientRecord,
  Membership,
  NotificationPreferencesConfig,
  OrgRole,
  Organization,
  Payment,
  PaymentHistoryEntry,
  PrepChecklistCategory,
  PrepChecklistItem,
  PrepStage,
  PrepTask,
  PrepTaskPriority,
  PrepTaskStatus,
  PurchaseItem,
  PurchaseStatus,
  RecipeIngredient,
  RecipeTemplate,
  RefundRecord,
  RegistrationStatus,
  SettlementStatus,
  SnackEvent,
  StatusTransitionRecord,
  UnitOfMeasure,
} from "@/types";

/*
 * Business rules. Everything that changes money, membership or event state lives here, runs on the server with the
 * Admin SDK, and checks the caller's role itself. Firestore rules deny all client writes, so this is the only write path.
 */

type Writer = { set(ref: FirebaseFirestore.DocumentReference, data: object): unknown };
type Ev = SnackEvent;
type Part = {
  id: string;
  event_id: string;
  org_id: string;
  user_id: string;
  status: RegistrationStatus;
  joined_at: string;
  cancelled_at: string | null;
  payment_id: string;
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
};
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

export async function assertManager(orgId: string, uid: string, adminOnly = false): Promise<OrgRole | "super"> {
  if (await isSuperAdmin(uid)) return "super";
  const r = await getRole(orgId, uid);
  if (!r || r === "participant" || (adminOnly && r !== "admin" && r !== "owner")) throw new DomainError("Not allowed");
  return r;
}

export async function assertCapability(orgId: string, uid: string, cap: Capability): Promise<OrgRole | "super"> {
  if (await isSuperAdmin(uid)) return "super";
  const r = await getRole(orgId, uid);
  if (!r || !can(r, cap)) throw new DomainError("Not allowed");
  return r;
}

export async function assertApprovalRole(
  orgId: string,
  uid: string,
  kind: keyof ApprovalHierarchyConfig,
): Promise<OrgRole | "super"> {
  if (await isSuperAdmin(uid)) return "super";
  const [r, org] = await Promise.all([getRole(orgId, uid), getById<Organization>(C.orgs, orgId)]);
  if (!r || !canApproveWithHierarchy(r, kind, org?.approval_hierarchy)) {
    throw new DomainError("Not allowed");
  }
  return r;
}

// ------------------------------------------------------------------ audit & notification writers
export interface AuditInput {
  orgId: string | null;
  eventId?: string | null;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  previousState?: Record<string, unknown> | null;
  newState?: Record<string, unknown> | null;
  reason?: string | null;
  details?: Record<string, unknown>;
}

export function writeAudit(w: Writer, input: AuditInput) {
  w.set(ref(C.activity, newId()), {
    org_id: input.orgId,
    event_id: input.eventId ?? null,
    actor_id: input.actorId,
    action: input.action,
    entity_type: input.entityType,
    entity_id: input.entityId,
    previous_state: input.previousState ?? null,
    new_state: input.newState ?? null,
    reason: input.reason ?? null,
    details: input.details ?? {},
    created_at: nowIso(),
  });
}

function log(w: Writer, orgId: string | null, eventId: string | null, actor: string | null, action: string, details: object = {}) {
  writeAudit(w, {
    orgId,
    eventId,
    actorId: actor,
    action,
    entityType: eventId ? "event" : "organization",
    entityId: eventId ?? orgId ?? "system",
    details: details as Record<string, unknown>,
  });
}

function buildNotificationOps(
  orgId: string,
  eventId: string | null,
  users: string[],
  type: string,
  title: string,
  body: string,
  link: string,
): BatchOp[] {
  const t = nowIso();
  return uniq(users).map((u) => ({
    type: "set" as const,
    ref: ref(C.notifications, newId()),
    data: { org_id: orgId, event_id: eventId, user_id: u, type, title, body, link, read_at: null, created_at: t },
  }));
}

// ------------------------------------------------------------------ organizations & invitations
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
  writeAudit(batch, {
    orgId: id,
    actorId: uid,
    action: "organization.created",
    entityType: "organization",
    entityId: id,
    newState: { name: clean, slug },
  });
  await batch.commit();
  return id;
}

export async function createInvitation(actor: string, orgId: string, email: string | undefined, role: OrgRole): Promise<string> {
  await assertCapability(orgId, actor, role !== "participant" ? "member.manage" : "member.invite");
  const token = randomBytes(24).toString("base64url");
  const invId = newId();
  const b = db().batch();
  b.set(ref(C.invitations, invId), {
    org_id: orgId,
    email: email?.toLowerCase() ?? null,
    role,
    token_hash: sha256(token),
    expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
    accepted_at: null,
    created_by: actor,
    created_at: nowIso(),
  });
  writeAudit(b, {
    orgId,
    actorId: actor,
    action: "invitation.created",
    entityType: "invitation",
    entityId: invId,
    newState: { role, email_restricted: Boolean(email) },
  });
  await b.commit();
  return token; // shown once; only the hash is stored
}

export async function acceptInvitation(uid: string, token: string): Promise<string> {
  const tokenHash = sha256(token);
  const found = await listWhere<{ org_id: string; email: string | null; role: OrgRole; expires_at: string; accepted_at: string | null }>(
    C.invitations,
    ["token_hash", tokenHash],
  );
  const invCandidate = found[0];
  if (!invCandidate) throw new DomainError("This invitation is invalid or has expired");

  return db().runTransaction(async (tx) => {
    const invRef = ref(C.invitations, invCandidate.id);
    const [invSnap, userSnap] = await Promise.all([tx.get(invRef), tx.get(ref(C.users, uid))]);
    if (!invSnap.exists) throw new DomainError("This invitation is invalid or has expired");
    const inv = invSnap.data() as { org_id: string; email: string | null; role: OrgRole; expires_at: string; accepted_at: string | null };
    if (inv.accepted_at || new Date(inv.expires_at) < new Date()) {
      throw new DomainError("This invitation is invalid or has expired");
    }
    const me = userSnap.exists ? (userSnap.data() as { email?: string }) : null;
    if (inv.email && inv.email.toLowerCase() !== (me?.email ?? "").toLowerCase()) {
      throw new DomainError("This invitation was sent to a different email address");
    }

    const mRef = ref(C.memberships, membershipId(inv.org_id, uid));
    const mSnap = await tx.get(mRef);
    const t = nowIso();
    if (!mSnap.exists) {
      tx.set(mRef, { org_id: inv.org_id, user_id: uid, role: inv.role, created_at: t });
    }
    tx.update(invRef, { accepted_at: t, accepted_by: uid });
    writeAudit(tx, {
      orgId: inv.org_id,
      actorId: uid,
      action: "member.joined",
      entityType: "membership",
      entityId: mRef.id,
      newState: { role: inv.role },
    });
    return inv.org_id;
  });
}

export async function resendInvitation(actor: string, orgId: string, invitationId: string): Promise<string> {
  const invRef = ref(C.invitations, invitationId);
  const snap = await invRef.get();
  if (!snap.exists) throw new DomainError("Invitation not found");
  const inv = snap.data() as { org_id: string; role: OrgRole; accepted_at: string | null };
  if (inv.org_id !== orgId) throw new DomainError("Invitation not found");
  await assertCapability(orgId, actor, inv.role !== "participant" ? "member.manage" : "member.invite");
  if (inv.accepted_at) throw new DomainError("This invitation was already accepted");

  const token = randomBytes(24).toString("base64url");
  const b = db().batch();
  b.update(invRef, {
    token_hash: sha256(token),
    expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
  });
  writeAudit(b, {
    orgId,
    actorId: actor,
    action: "invitation.resent",
    entityType: "invitation",
    entityId: invitationId,
    newState: { role: inv.role },
  });
  await b.commit();
  return token;
}

export async function updateOrganizationSettings(
  actor: string,
  orgId: string,
  patch: {
    name: string;
    logo_path?: string | null;
    contact_email?: string | null;
    contact_phone?: string | null;
    timezone: string;
    default_currency: "INR" | "USD" | "EUR" | "GBP" | "AED";
    date_format: "DD/MM/YYYY" | "MM/DD/YYYY" | "YYYY-MM-DD";
    event_defaults?: EventDefaultsConfig;
    approval_hierarchy?: ApprovalHierarchyConfig;
    notification_preferences?: NotificationPreferencesConfig;
  },
): Promise<void> {
  await assertCapability(orgId, actor, "org.settings");
  const prev = await getById<Organization>(C.orgs, orgId);
  if (!prev) throw new DomainError("Organization not found");

  const b = db().batch();
  b.update(ref(C.orgs, orgId), patch);
  writeAudit(b, {
    orgId,
    actorId: actor,
    action: "organization.settings_updated",
    entityType: "organization",
    entityId: orgId,
    previousState: { name: prev.name, timezone: prev.timezone, default_currency: prev.default_currency ?? "INR" },
    newState: { name: patch.name, timezone: patch.timezone, default_currency: patch.default_currency },
  });
  await b.commit();
}

export async function changeMemberRole(actor: string, orgId: string, targetUid: string, role: OrgRole): Promise<void> {
  if (targetUid === actor) throw new DomainError("You cannot change your own role");
  const actorRole = await assertCapability(orgId, actor, "member.manage");
  if (role === "owner" && actorRole !== "owner" && actorRole !== "super") {
    throw new DomainError("Only organization owners can assign the owner role");
  }
  const mRef = ref(C.memberships, membershipId(orgId, targetUid));
  const snap = await mRef.get();
  if (!snap.exists) throw new DomainError("Member not found");
  const prevRole = (snap.data() as { role: OrgRole }).role;
  if (prevRole === "owner" && actorRole !== "owner" && actorRole !== "super") {
    throw new DomainError("Only organization owners can change another owner's role");
  }
  if (prevRole === role) return;

  if (["owner", "admin"].includes(prevRole) && !["owner", "admin"].includes(role)) {
    const all = await listWhere<{ role: OrgRole }>(C.memberships, ["org_id", orgId]);
    const privileged = all.filter((m) => m.role === "owner" || m.role === "admin");
    if (privileged.length <= 1) throw new DomainError("Organization must have at least one admin or owner");
  }

  const b = db().batch();
  b.update(mRef, { role });
  writeAudit(b, {
    orgId,
    actorId: actor,
    action: "member.role_changed",
    entityType: "membership",
    entityId: mRef.id,
    previousState: { role: prevRole },
    newState: { role },
  });
  await b.commit();
}

export async function removeMember(actor: string, orgId: string, targetUid: string): Promise<void> {
  if (targetUid === actor) throw new DomainError("You cannot remove yourself");
  const actorRole = await assertCapability(orgId, actor, "member.manage");
  const mRef = ref(C.memberships, membershipId(orgId, targetUid));
  const snap = await mRef.get();
  if (!snap.exists) return;
  const prevRole = (snap.data() as { role: OrgRole }).role;
  if (prevRole === "owner" && actorRole !== "owner" && actorRole !== "super") {
    throw new DomainError("Only organization owners can remove another owner");
  }
  if (prevRole === "owner" || prevRole === "admin") {
    const all = await listWhere<{ role: OrgRole }>(C.memberships, ["org_id", orgId]);
    const privileged = all.filter((m) => m.role === "owner" || m.role === "admin");
    if (privileged.length <= 1) throw new DomainError("Cannot remove the last admin or owner of the organization");
  }
  const b = db().batch();
  b.delete(mRef);
  writeAudit(b, {
    orgId,
    actorId: actor,
    action: "member.removed",
    entityType: "membership",
    entityId: mRef.id,
    previousState: { role: prevRole, user_id: targetUid },
  });
  await b.commit();
}

// ------------------------------------------------------------------ events
export type EventRow = Omit<
  Ev,
  "id" | "org_id" | "code" | "status" | "prep_stage" | "complimentary_portions" | "share_token" | "is_demo" | "created_at" | "dish_photo_path"
>;

export async function createEvent(actor: string, orgId: string, row: EventRow, photoPath?: string | null): Promise<string> {
  await assertCapability(orgId, actor, "event.create");
  const id = newId();
  const year = row.event_date.slice(0, 4);
  const t = nowIso();
  await db().runTransaction(async (tx) => {
    const cRef = ref(C.counters, `ev_${orgId}_${year}`);
    const n = ((await tx.get(cRef)).data()?.n as number | undefined) ?? 0;
    const code = `EVT-${year}-${String(n + 1).padStart(3, "0")}`;
    tx.set(cRef, { n: n + 1 });
    tx.set(ref(C.events, id), {
      ...row,
      org_id: orgId,
      code,
      status: "draft",
      prep_stage: "awaiting_collection_closure",
      complimentary_portions: 0,
      share_token: randomBytes(16).toString("hex"),
      is_demo: false,
      dish_photo_path: photoPath ?? null,
      is_archived: false,
      status_history: [],
      created_by: actor,
      created_at: t,
    });
    writeAudit(tx, {
      orgId,
      eventId: id,
      actorId: actor,
      action: "event.created",
      entityType: "event",
      entityId: id,
      newState: { code, title: row.title, dish_name: row.dish_name, status: "draft" },
    });
  });
  return id;
}

export async function updateEvent(actor: string, eventId: string, row: Partial<EventRow> & { dish_photo_path?: string | null }): Promise<void> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) throw new DomainError("Event not found");
  await assertCapability(ev.org_id, actor, "event.manage");
  if (["completed", "closed"].includes(ev.status)) throw new DomainError("Completed or closed events cannot be edited");
  const b = db().batch();
  b.update(ref(C.events, eventId), row);
  writeAudit(b, {
    orgId: ev.org_id,
    eventId,
    actorId: actor,
    action: "event.updated",
    entityType: "event",
    entityId: eventId,
    previousState: { title: ev.title, dish_name: ev.dish_name, contribution_amount: ev.contribution_amount },
    newState: { title: row.title ?? ev.title, dish_name: row.dish_name ?? ev.dish_name, contribution_amount: row.contribution_amount ?? ev.contribution_amount },
  });
  await b.commit();
}

export async function deleteDraftEvent(actor: string, eventId: string): Promise<void> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) return;
  await assertCapability(ev.org_id, actor, "event.manage");
  if (ev.status !== "draft") throw new DomainError("Only drafts can be deleted");
  const b = db().batch();
  b.delete(ref(C.events, eventId));
  writeAudit(b, {
    orgId: ev.org_id,
    eventId,
    actorId: actor,
    action: "event.deleted",
    entityType: "event",
    entityId: eventId,
    previousState: { title: ev.title, status: ev.status },
  });
  await b.commit();
}

export async function archiveEvent(actor: string, eventId: string, archived: boolean): Promise<void> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) throw new DomainError("Event not found");
  await assertCapability(ev.org_id, actor, "event.manage");
  if (!["completed", "closed", "cancelled"].includes(ev.status)) {
    throw new DomainError("Only completed, closed, or cancelled events can be archived");
  }
  const b = db().batch();
  b.update(ref(C.events, eventId), { is_archived: archived });
  writeAudit(b, {
    orgId: ev.org_id,
    eventId,
    actorId: actor,
    action: archived ? "event.archived" : "event.unarchived",
    entityType: "event",
    entityId: eventId,
    previousState: { is_archived: Boolean(ev.is_archived) },
    newState: { is_archived: archived },
  });
  await b.commit();
}

export async function setComplimentary(actor: string, eventId: string, n: number): Promise<void> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) throw new DomainError("Event not found");
  await assertCapability(ev.org_id, actor, "event.manage");
  const next = Math.max(0, Math.min(500, Math.floor(n) || 0));
  const b = db().batch();
  b.update(ref(C.events, eventId), { complimentary_portions: next });
  writeAudit(b, {
    orgId: ev.org_id,
    eventId,
    actorId: actor,
    action: "event.complimentary_updated",
    entityType: "event",
    entityId: eventId,
    previousState: { complimentary_portions: ev.complimentary_portions },
    newState: { complimentary_portions: next },
  });
  await b.commit();
}

async function transition(
  actor: string,
  actorRole: OrgRole | "super",
  eventId: string,
  to: EventStatus,
  opts: { stage?: PrepStage; validate: boolean; reason?: string | null },
): Promise<void> {
  const pendingNotifications: BatchOp[] = [];

  await db().runTransaction(async (tx) => {
    const evSnap = await tx.get(ref(C.events, eventId));
    if (!evSnap.exists) throw new DomainError("Event not found");
    const ev = { ...(evSnap.data() as Ev), id: eventId };

    const [paySnap, partSnap, memSnap, orgSnap] = await Promise.all([
      tx.get(db().collection(C.payments).where("event_id", "==", eventId)),
      tx.get(db().collection(C.participants).where("event_id", "==", eventId)),
      tx.get(db().collection(C.memberships).where("org_id", "==", ev.org_id)),
      tx.get(ref(C.orgs, ev.org_id)),
    ]);

    if (opts.validate) {
      const orgData = orgSnap.data() as Organization | undefined;
      const check = validateTransition(ev, to, actorRole, opts.reason, orgData?.approval_hierarchy);
      if (!check.ok) throw new DomainError(check.error);
    }
    const pays = paySnap.docs.map((d) => ({ ...(d.data() as Payment), id: d.id }));
    const parts = partSnap.docs.map((d) => ({ ...(d.data() as Part), id: d.id }));
    const tz = (orgSnap.data()?.timezone as string) ?? "Asia/Kolkata";
    const t = nowIso();

    const record: StatusTransitionRecord = {
      from: ev.status,
      to,
      actor_id: actor,
      timestamp: t,
      reason: opts.reason?.trim() || null,
    };

    const patch: Record<string, unknown> = {
      status: to,
      prep_stage: opts.stage ?? defaultPrepStage(to, ev.prep_stage),
      status_history: [...(ev.status_history ?? []).slice(-49), record],
    };
    if (to === "cancelled") {
      patch.cancelled_at = t;
      patch.cancellation_reason = opts.reason?.trim() || null;
    }
    if (to === "closed" || to === "completed") {
      patch.closed_at = t;
    }

    tx.update(ref(C.events, eventId), patch);

    if (to === "collection_closed") {
      for (const p of pays) if (p.status === "pending") tx.update(ref(C.payments, p.id), { status: "expired" });
    } else if (to === "open_for_joining" && ["collection_closed", "collection_closing"].includes(ev.status)) {
      const joined = new Set(parts.filter((p) => p.status === "joined").map((p) => p.id));
      for (const p of pays) if (p.status === "expired" && joined.has(p.participant_id)) tx.update(ref(C.payments, p.id), { status: "pending" });
    }

    writeAudit(tx, {
      orgId: ev.org_id,
      eventId,
      actorId: actor,
      action: `event.status.${to}`,
      entityType: "event",
      entityId: eventId,
      previousState: { status: ev.status },
      newState: { status: to },
      reason: opts.reason ?? null,
      details: { from: ev.status, to },
    });

    const time = formatTime(ev.serving_time, tz);
    const link = `/events/${eventId}`;
    const joinedUsers = parts.filter((p) => p.status === "joined").map((p) => p.user_id);
    const paidUsers = pays.filter((p) => p.status === "paid").map((p) => p.user_id);

    if ((to === "published" || to === "open_for_joining") && ["draft", "approved"].includes(ev.status)) {
      pendingNotifications.push(
        ...buildNotificationOps(
          ev.org_id,
          eventId,
          memSnap.docs.map((d) => d.data().user_id as string).filter((u) => u !== actor),
          "event_published",
          `🥘 ${ev.dish_name} is on the menu`,
          `${ev.title} — ${ev.is_free ? "Free event" : `${ev.currency} ${ev.contribution_amount} per person`}. Serving ${time} at ${ev.location}.`,
          link,
        ),
      );
    } else if (to === "collection_closed") {
      pendingNotifications.push(
        ...buildNotificationOps(ev.org_id, eventId, joinedUsers, "collection_closed", "Collection closed", `Registration for ${ev.dish_name} is now closed.`, link),
      );
    } else if (to === "preparation_started") {
      pendingNotifications.push(
        ...buildNotificationOps(ev.org_id, eventId, paidUsers, "preparation_started", "Cooking has started", `${ev.dish_name} is being prepared.`, link),
      );
    } else if (to === "snacks_ready") {
      pendingNotifications.push(
        ...buildNotificationOps(
          ev.org_id,
          eventId,
          paidUsers,
          "snacks_ready",
          "🥘 SNACKS ARE READY!",
          `Today's dish: ${ev.dish_name}.\nYour evening snack is ready!\n📍 Location: ${ev.location}\n🕓 Time: ${time}\nCome and enjoy!\nDish is yours. ❤️`,
          link,
        ),
      );
    } else if (to === "cancelled") {
      pendingNotifications.push(
        ...buildNotificationOps(
          ev.org_id,
          eventId,
          joinedUsers,
          "event_cancelled",
          "Event cancelled",
          `${ev.title} has been cancelled.${opts.reason ? ` Reason: ${opts.reason}.` : ""} Contact the organizer about any refund.`,
          link,
        ),
      );
    }
  });

  if (pendingNotifications.length > 0) {
    await commitInChunks(pendingNotifications);
  }
}

async function assertPreparationReady(eventId: string): Promise<void> {
  const [checks, tasks] = await Promise.all([
    listWhere<PrepChecklistItem>(C.prepChecklists, ["event_id", eventId]),
    listWhere<PrepTask>(C.prepTasks, ["event_id", eventId]),
  ]);
  const incompleteMandatory = checks.filter((c) => c.mandatory && !c.is_done);
  if (incompleteMandatory.length > 0) {
    throw new DomainError(`Complete mandatory checklist items first: ${incompleteMandatory.map((c) => c.title).join(", ")}`);
  }
  const blockedTasks = tasks.filter((t) => t.status === "blocked");
  if (blockedTasks.length > 0) {
    throw new DomainError(`Resolve blocked preparation tasks first: ${blockedTasks.map((t) => t.title).join(", ")}`);
  }
}

export async function setEventStatus(actor: string, eventId: string, to: EventStatus, reason?: string | null): Promise<void> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) throw new DomainError("Event not found");
  const role =
    to === "approved" && ev.status === "pending_approval"
      ? await assertApprovalRole(ev.org_id, actor, "event_approval_roles")
      : to === "closed"
        ? await assertCapability(ev.org_id, actor, "event.close")
        : await assertCapability(ev.org_id, actor, "event.manage");
  if (to === "snacks_ready") await assertPreparationReady(eventId);
  await transition(actor, role, eventId, to, { validate: true, reason });
}

export async function setPrepStage(actor: string, eventId: string, stage: PrepStage): Promise<void> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) throw new DomainError("Event not found");
  const role = await assertCapability(ev.org_id, actor, "food.plan");
  if (!isPreparationUnlockedStatus(ev.status)) {
    throw new DomainError("Close collection before updating preparation");
  }
  if (stage === "awaiting_collection_closure") throw new DomainError("Choose a later stage");
  if (stage === "snacks_ready") await assertPreparationReady(eventId);
  const status: EventStatus = {
    ready_to_prepare: "collection_closed",
    ingredients_purchased: "collection_closed",
    preparation_started: "preparation_started",
    cooking_completed: "preparation_started",
    snacks_ready: "snacks_ready",
    distribution_completed: "completed",
  }[stage] as EventStatus;

  if (status === ev.status) {
    const b = db().batch();
    b.update(ref(C.events, eventId), { prep_stage: stage });
    writeAudit(b, {
      orgId: ev.org_id,
      eventId,
      actorId: actor,
      action: "event.prep_stage",
      entityType: "event",
      entityId: eventId,
      previousState: { prep_stage: ev.prep_stage },
      newState: { prep_stage: stage },
      details: { stage },
    });
    await b.commit();
  } else {
    await transition(actor, role, eventId, status, { stage, validate: false });
  }
}

// ------------------------------------------------------------------ event templates
export async function createEventTemplate(
  actor: string,
  orgId: string,
  eventId: string,
  name: string,
  description?: string,
): Promise<string> {
  await assertCapability(orgId, actor, "event.create");
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev || ev.org_id !== orgId) throw new DomainError("Event not found");
  const id = newId();
  const tpl: Omit<EventTemplate, "id"> = {
    org_id: orgId,
    name: name.trim(),
    description: description?.trim() || ev.description || null,
    category: ev.category ?? "snacks",
    dish_name: ev.dish_name,
    dish_description: ev.dish_description,
    contribution_amount: Number(ev.contribution_amount),
    currency: ev.currency,
    location: ev.location,
    is_free: Boolean(ev.is_free || Number(ev.contribution_amount) === 0),
    participation_scope: ev.participation_scope ?? "organization",
    waitlist_enabled: Boolean(ev.waitlist_enabled),
    food_plan: ev.food_plan ?? [],
    estimated_budget: ev.estimated_budget ?? null,
    requires_approval: Boolean(ev.requires_approval),
    created_by: actor,
    created_at: nowIso(),
  };
  const b = db().batch();
  b.set(ref(C.templates, id), tpl);
  writeAudit(b, {
    orgId,
    eventId,
    actorId: actor,
    action: "template.created",
    entityType: "event_template",
    entityId: id,
    newState: { name: tpl.name, dish_name: tpl.dish_name },
  });
  await b.commit();
  return id;
}

export async function deleteEventTemplate(actor: string, orgId: string, templateId: string): Promise<void> {
  await assertCapability(orgId, actor, "event.create");
  const tRef = ref(C.templates, templateId);
  const snap = await tRef.get();
  if (!snap.exists || snap.data()?.org_id !== orgId) return;
  const b = db().batch();
  b.delete(tRef);
  writeAudit(b, {
    orgId,
    actorId: actor,
    action: "template.deleted",
    entityType: "event_template",
    entityId: templateId,
  });
  await b.commit();
}

// ------------------------------------------------------------------ participation
export interface JoinEventOptions {
  dietary_preference?: DietaryPreference | null;
  dietary_notes?: string | null;
  allergies?: string | null;
  byManager?: string;
}

export async function joinEvent(
  uid: string,
  eventId: string,
  opts: JoinEventOptions = {},
): Promise<{ paymentId: string; waitlisted?: boolean; pendingApproval?: boolean }> {
  const ev0 = await getById<Ev>(C.events, eventId);
  if (!ev0) throw new DomainError("Event not found");
  await assertMember(ev0.org_id, uid).catch(() => {
    throw new DomainError("Event not found");
  });
  if (opts.byManager) {
    await assertCapability(ev0.org_id, opts.byManager, "participant.manage");
  }
  const me = await getById<{ full_name: string; email: string }>(C.users, uid);

  let notifyOrganizerOp: BatchOp | null = null;
  const res = await db().runTransaction(async (tx) => {
    const evSnap = await tx.get(ref(C.events, eventId));
    const ev = { ...(evSnap.data() as Ev), id: eventId };
    const pRef = ref(C.participants, participantId(eventId, uid));
    const [pSnap, joinedSnap, waitlistedSnap, paysSnap] = await Promise.all([
      tx.get(pRef),
      tx.get(db().collection(C.participants).where("event_id", "==", eventId).where("status", "==", "joined")),
      tx.get(db().collection(C.participants).where("event_id", "==", eventId).where("status", "==", "waitlisted")),
      tx.get(db().collection(C.payments).where("event_id", "==", eventId)),
    ]);

    if (ev.status !== "open_for_joining") throw new DomainError("This event is not open for joining");
    if (!opts.byManager && new Date(ev.collection_deadline) < new Date()) throw new DomainError("The collection deadline has passed");
    const existing = pSnap.exists ? (pSnap.data() as Part) : null;
    if (existing && ["joined", "pending_approval", "waitlisted"].includes(existing.status)) {
      throw new DomainError("You have already joined this event");
    }

    const isFull = Boolean(ev.max_participants && joinedSnap.size >= ev.max_participants);
    if (isFull && !ev.waitlist_enabled) throw new DomainError("This event is full");

    const needsApproval = Boolean(ev.registration_requires_approval) && !opts.byManager;
    const nextPartStatus: RegistrationStatus = needsApproval ? "pending_approval" : isFull ? "waitlisted" : "joined";
    const waitlistPos = nextPartStatus === "waitlisted" ? waitlistedSnap.size + 1 : null;
    const isFree = Boolean(ev.is_free || Number(ev.contribution_amount) === 0);
    const t = nowIso();

    const dietaryFields = {
      dietary_preference: opts.dietary_preference ?? existing?.dietary_preference ?? null,
      dietary_notes: opts.dietary_notes ?? existing?.dietary_notes ?? null,
      allergies: opts.allergies ?? existing?.allergies ?? null,
    };

    let paymentId: string;
    if (existing) {
      paymentId = existing.payment_id;
      tx.update(pRef, {
        status: nextPartStatus,
        cancelled_at: null,
        joined_at: t,
        waitlist_position: waitlistPos,
        offer_expires_at: null,
        ...dietaryFields,
      });
      const old = paysSnap.docs.find((d) => d.id === paymentId);
      if (old && ["expired", "pending"].includes(old.data().status)) {
        tx.update(ref(C.payments, paymentId), {
          status: isFree && nextPartStatus === "joined" ? "paid" : "pending",
          amount: ev.contribution_amount,
          verified_at: isFree && nextPartStatus === "joined" ? t : null,
        });
      }
    } else {
      paymentId = newId();
      const taken = new Set(paysSnap.docs.map((d) => d.data().reference as string));
      const name = (me?.full_name || (me?.email ?? "").split("@")[0] || "").replace(/[^A-Za-z]/g, "").slice(0, 8).toUpperCase() || "GUEST";
      const base = `OSC-${ev.event_date.slice(0, 4)}-${ev.code.split("-")[2]}-${name}`;
      let reference = base;
      let n = 1;
      while (taken.has(reference)) reference = `${base}-${++n}`;

      tx.set(pRef, {
        event_id: eventId,
        org_id: ev.org_id,
        user_id: uid,
        status: nextPartStatus,
        joined_at: t,
        cancelled_at: null,
        payment_id: paymentId,
        waitlist_position: waitlistPos,
        offer_expires_at: null,
        attendance_status: "not_checked_in",
        checked_in_at: null,
        checked_in_by: null,
        attendance_history: [],
        distribution_status: "pending",
        distributed_at: null,
        distributed_by: null,
        allocated_portions: 1,
        ...dietaryFields,
      });
      tx.set(ref(C.payments, paymentId), {
        org_id: ev.org_id,
        event_id: eventId,
        participant_id: pRef.id,
        user_id: uid,
        amount: ev.contribution_amount,
        currency: ev.currency,
        reference,
        status: isFree && nextPartStatus === "joined" ? "paid" : "pending",
        upi_txn_ref: null,
        proof_path: null,
        provider: "manual",
        submitted_at: isFree ? t : null,
        verified_by: null,
        verified_at: isFree && nextPartStatus === "joined" ? t : null,
        rejection_reason: null,
        is_demo: ev.is_demo,
        created_at: t,
      });
    }

    log(
      tx,
      ev.org_id,
      eventId,
      opts.byManager ?? uid,
      nextPartStatus === "waitlisted"
        ? "participant.waitlisted"
        : nextPartStatus === "pending_approval"
          ? "participant.pending_approval"
          : "participant.joined",
      opts.byManager ? { registered_for: uid } : {},
    );
    if (ev.organizer_id && ev.organizer_id !== (opts.byManager ?? uid)) {
      notifyOrganizerOp = {
        type: "set",
        ref: ref(C.notifications, newId()),
        data: {
          org_id: ev.org_id,
          event_id: eventId,
          user_id: ev.organizer_id,
          type: "participant_joined",
          title:
            nextPartStatus === "waitlisted"
              ? "New waitlist entry"
              : nextPartStatus === "pending_approval"
                ? "Registration awaiting approval"
                : "New participant",
          body: `${me?.full_name || "Someone"} ${nextPartStatus === "waitlisted" ? "joined the waitlist for" : nextPartStatus === "pending_approval" ? "requested to join" : "joined"} ${ev.dish_name}.`,
          link: `/events/${eventId}/participants`,
          read_at: null,
          created_at: t,
        },
      };
    }
    return {
      paymentId,
      waitlisted: nextPartStatus === "waitlisted",
      pendingApproval: nextPartStatus === "pending_approval",
    };
  });

  if (notifyOrganizerOp) await commitInChunks([notifyOrganizerOp]);
  return res;
}

export async function approveParticipant(actor: string, partId: string): Promise<void> {
  const part = await getById<Part>(C.participants, partId);
  if (!part) throw new DomainError("Participant not found");
  await assertCapability(part.org_id, actor, "participant.manage");
  if (part.status !== "pending_approval") throw new DomainError("Only pending registrations can be approved");

  const ev = await getById<Ev>(C.events, part.event_id);
  if (!ev) throw new DomainError("Event not found");

  const joinedSnap = await db().collection(C.participants).where("event_id", "==", part.event_id).where("status", "==", "joined").get();
  const isFull = Boolean(ev.max_participants && joinedSnap.size >= ev.max_participants);
  if (isFull && !ev.waitlist_enabled) throw new DomainError("Event capacity is full");

  const nextStatus: RegistrationStatus = isFull ? "waitlisted" : "joined";
  const isFree = Boolean(ev.is_free || Number(ev.contribution_amount) === 0);
  const t = nowIso();

  const ops: BatchOp[] = [
    {
      type: "update",
      ref: ref(C.participants, partId),
      data: { status: nextStatus },
    },
    ...(isFree && nextStatus === "joined"
      ? [{ type: "update" as const, ref: ref(C.payments, part.payment_id), data: { status: "paid", verified_at: t } }]
      : []),
    {
      type: "set",
      ref: ref(C.notifications, newId()),
      data: {
        org_id: part.org_id,
        event_id: part.event_id,
        user_id: part.user_id,
        type: "registration_approved",
        title: nextStatus === "waitlisted" ? "Added to waitlist" : "Registration approved",
        body:
          nextStatus === "waitlisted"
            ? `Your registration for ${ev.dish_name} was approved and placed on the waitlist.`
            : `Your registration for ${ev.dish_name} is approved!`,
        link: isFree ? `/events/${ev.id}` : `/pay/${part.payment_id}`,
        read_at: null,
        created_at: t,
      },
    },
    {
      type: "set",
      ref: ref(C.activity, newId()),
      data: {
        org_id: part.org_id,
        event_id: part.event_id,
        actor_id: actor,
        action: "participant.approved",
        entity_type: "participant",
        entity_id: partId,
        newState: { status: nextStatus },
        created_at: t,
      },
    },
  ];
  await commitInChunks(ops);
}

export async function promoteNextWaitlisted(actor: string | null, eventId: string): Promise<string | null> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) return null;
  if (actor) await assertCapability(ev.org_id, actor, "participant.manage");

  const waitlisted = (await listWhere<Part>(C.participants, ["event_id", eventId], ["status", "waitlisted"])).sort((a, b) =>
    a.joined_at.localeCompare(b.joined_at),
  );
  const next = waitlisted[0];
  if (!next) return null;

  const isFree = Boolean(ev.is_free || Number(ev.contribution_amount) === 0);
  const t = nowIso();
  const offerExpiresAt = ev.waitlist_auto_promote === false ? new Date(Date.now() + 2 * 3600_000).toISOString() : null;

  const ops: BatchOp[] = [
    {
      type: "update",
      ref: ref(C.participants, next.id),
      data: { status: "joined", waitlist_position: null, offer_expires_at: offerExpiresAt },
    },
    ...(isFree
      ? [{ type: "update" as const, ref: ref(C.payments, next.payment_id), data: { status: "paid", verified_at: t } }]
      : []),
    ...waitlisted.slice(1).map((w, idx) => ({
      type: "update" as const,
      ref: ref(C.participants, w.id),
      data: { waitlist_position: idx + 1 },
    })),
    {
      type: "set",
      ref: ref(C.notifications, newId()),
      data: {
        org_id: ev.org_id,
        event_id: eventId,
        user_id: next.user_id,
        type: "waitlist_promoted",
        title: "Spot available!",
        body: `A spot opened up for ${ev.dish_name}. You have been promoted from the waitlist.${offerExpiresAt ? " Complete payment within 2 hours to keep your spot." : ""}`,
        link: isFree ? `/events/${eventId}` : `/pay/${next.payment_id}`,
        read_at: null,
        created_at: t,
      },
    },
    {
      type: "set",
      ref: ref(C.activity, newId()),
      data: {
        org_id: ev.org_id,
        event_id: eventId,
        actor_id: actor,
        action: "participant.waitlist_promoted",
        entity_type: "participant",
        entity_id: next.id,
        newState: { status: "joined" },
        created_at: t,
      },
    },
  ];
  await commitInChunks(ops);
  return next.user_id;
}

export async function expireWaitlistOffers(actor: string, eventId: string): Promise<number> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) throw new DomainError("Event not found");
  await assertCapability(ev.org_id, actor, "participant.manage");
  const joined = await listWhere<Part>(C.participants, ["event_id", eventId], ["status", "joined"]);
  const now = Date.now();
  let expiredCount = 0;

  for (const p of joined) {
    if (!p.offer_expires_at || new Date(p.offer_expires_at).getTime() >= now) continue;
    const pay = await getById<Pay>(C.payments, p.payment_id);
    if (pay && pay.status === "paid") continue;
    const b = db().batch();
    b.update(ref(C.participants, p.id), { status: "cancelled", cancelled_at: nowIso(), offer_expires_at: null });
    if (pay) b.update(ref(C.payments, pay.id), { status: "expired" });
    writeAudit(b, {
      orgId: ev.org_id,
      eventId,
      actorId: actor,
      action: "participant.offer_expired",
      entityType: "participant",
      entityId: p.id,
    });
    await b.commit();
    expiredCount++;
    await promoteNextWaitlisted(actor, eventId);
  }
  return expiredCount;
}

export async function joinByToken(uid: string, token: string): Promise<string> {
  const ev = (await listWhere<Ev>(C.events, ["share_token", token]))[0];
  if (!ev || ["draft", "pending_approval"].includes(ev.status)) throw new DomainError("Invitation link is not valid");
  if (!(await getRole(ev.org_id, uid))) {
    if (ev.visibility !== "invite_link") throw new DomainError("This event is only open to members of the organization");
    await ref(C.memberships, membershipId(ev.org_id, uid)).set({ org_id: ev.org_id, user_id: uid, role: "participant", created_at: nowIso() });
  }
  return ev.id;
}

export async function leaveEvent(uid: string, eventId: string): Promise<void> {
  const ev = await getById<Ev>(C.events, eventId);
  const part = await getById<Part>(C.participants, participantId(eventId, uid));
  if (!ev || !part || !["joined", "waitlisted", "pending_approval"].includes(part.status)) throw new DomainError("You have not joined this event");
  const pay = await getById<Pay>(C.payments, part.payment_id);
  if (new Date(ev.collection_deadline) < new Date() || !isRegistrationOpenStatus(ev.status)) {
    throw new DomainError("The deadline has passed. Ask the organizer to remove you");
  }
  if (pay && !ev.is_free && ["paid", "awaiting_verification"].includes(pay.status)) {
    throw new DomainError("You have a payment on record. Ask the organizer for a refund first");
  }
  const wasJoined = part.status === "joined";
  const b = db().batch();
  b.update(ref(C.participants, part.id), { status: "cancelled", cancelled_at: nowIso(), waitlist_position: null });
  if (pay) b.update(ref(C.payments, pay.id), { status: "expired" });
  log(b, ev.org_id, eventId, uid, "participant.left");
  await b.commit();

  if (wasJoined && ev.waitlist_enabled && ev.waitlist_auto_promote !== false) {
    await promoteNextWaitlisted(null, eventId);
  }
}

export async function removeParticipant(actor: string, partId: string): Promise<void> {
  const part = await getById<Part>(C.participants, partId);
  if (!part) throw new DomainError("Participant not found");
  await assertCapability(part.org_id, actor, "participant.manage");
  const pay = await getById<Pay>(C.payments, part.payment_id);
  if (pay?.status === "paid" && Number(pay.amount) > 0) throw new DomainError("Refund the payment before removing this participant");
  const wasJoined = part.status === "joined";
  const b = db().batch();
  b.update(ref(C.participants, partId), { status: "cancelled", cancelled_at: nowIso(), waitlist_position: null });
  if (pay && pay.status !== "refunded") b.update(ref(C.payments, pay.id), { status: "expired" });
  writeAudit(b, {
    orgId: part.org_id,
    eventId: part.event_id,
    actorId: actor,
    action: "participant.removed",
    entityType: "participant",
    entityId: partId,
    details: { participant: partId },
  });
  await b.commit();

  if (wasJoined) {
    const ev = await getById<Ev>(C.events, part.event_id);
    if (ev?.waitlist_enabled && ev.waitlist_auto_promote !== false) {
      await promoteNextWaitlisted(actor, part.event_id);
    }
  }
}

// ------------------------------------------------------------------ attendance & distribution
export async function markAttendance(
  actor: string,
  partId: string,
  status: AttendanceStatus,
  opts: { correction?: boolean; note?: string } = {},
): Promise<void> {
  const part = await getById<Part>(C.participants, partId);
  if (!part) throw new DomainError("Participant not found");
  await assertCapability(part.org_id, actor, "participant.manage");
  if (part.status !== "joined") throw new DomainError("Only joined participants can be marked for attendance");

  const current = part.attendance_status ?? "not_checked_in";
  if (current === "checked_in" && status === "checked_in" && !opts.correction) {
    throw new DomainError("Participant is already checked in");
  }

  const t = nowIso();
  const entry: AttendanceRecord = { status, actor_id: actor, timestamp: t, note: opts.note ?? null };
  const history = [...(part.attendance_history ?? []).slice(-19), entry];
  const b = db().batch();
  b.update(ref(C.participants, partId), {
    attendance_status: status,
    checked_in_at: status === "checked_in" ? t : part.checked_in_at ?? null,
    checked_in_by: status === "checked_in" ? actor : part.checked_in_by ?? null,
    attendance_history: history,
  });
  writeAudit(b, {
    orgId: part.org_id,
    eventId: part.event_id,
    actorId: actor,
    action: opts.correction ? "attendance.corrected" : "attendance.marked",
    entityType: "participant",
    entityId: partId,
    previousState: { attendance_status: current },
    newState: { attendance_status: status },
    reason: opts.note ?? null,
  });
  await b.commit();
}

export async function checkInByCode(actor: string, eventId: string, code: string): Promise<string> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) throw new DomainError("Event not found");
  await assertCapability(ev.org_id, actor, "participant.manage");
  const clean = code.trim().toUpperCase();
  if (!clean) throw new DomainError("Enter a check-in reference code");

  const pays = await listWhere<Pay>(C.payments, ["event_id", eventId]);
  const matchedPay = pays.find((p) => p.reference.toUpperCase() === clean);
  const partId = matchedPay ? matchedPay.participant_id : code.trim();
  await markAttendance(actor, partId, "checked_in", { note: `QR/Code check-in (${clean})` });
  return partId;
}

export async function markDistribution(actor: string, partId: string, status: DistributionStatus): Promise<void> {
  const part = await getById<Part>(C.participants, partId);
  if (!part) throw new DomainError("Participant not found");
  await assertCapability(part.org_id, actor, "task.assign");
  if (part.status !== "joined") throw new DomainError("Only joined participants can receive food distribution");

  const t = nowIso();
  const b = db().batch();
  b.update(ref(C.participants, partId), {
    distribution_status: status,
    distributed_at: status === "distributed" ? t : null,
    distributed_by: status === "distributed" ? actor : null,
  });
  writeAudit(b, {
    orgId: part.org_id,
    eventId: part.event_id,
    actorId: actor,
    action: `distribution.${status}`,
    entityType: "participant",
    entityId: partId,
    previousState: { distribution_status: part.distribution_status ?? "pending" },
    newState: { distribution_status: status },
  });
  await b.commit();
}

export async function bulkMarkUncollected(actor: string, eventId: string): Promise<number> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) throw new DomainError("Event not found");
  await assertCapability(ev.org_id, actor, "task.assign");
  const parts = await listWhere<Part>(C.participants, ["event_id", eventId], ["status", "joined"]);
  const pending = parts.filter((p) => (p.distribution_status ?? "pending") === "pending");
  if (pending.length === 0) return 0;

  const ops: BatchOp[] = pending.map((p) => ({
    type: "update",
    ref: ref(C.participants, p.id),
    data: { distribution_status: "uncollected" },
  }));
  ops.push({
    type: "set",
    ref: ref(C.activity, newId()),
    data: {
      org_id: ev.org_id,
      event_id: eventId,
      actor_id: actor,
      action: "distribution.bulk_uncollected",
      entity_type: "event",
      entity_id: eventId,
      details: { count: pending.length },
      created_at: nowIso(),
    },
  });
  await commitInChunks(ops);
  return pending.length;
}

// ------------------------------------------------------------------ payments
const TXN = /^[A-Z0-9]{6,32}$/;

function appendHistory(pay: Payment, entry: PaymentHistoryEntry): PaymentHistoryEntry[] {
  return [...(pay.submission_history ?? []).slice(-29), entry];
}

export async function submitPayment(uid: string, paymentId: string, txnInput: string, proofPath: string | null): Promise<{ ok: boolean; error?: string }> {
  const txn = txnInput.replace(/\s+/g, "").toUpperCase();
  const pendingNotifs: BatchOp[] = [];

  const result = await db().runTransaction(async (tx) => {
    const pSnap = await tx.get(ref(C.payments, paymentId));
    const pay = pSnap.exists ? ({ ...(pSnap.data() as Payment), id: paymentId }) : null;
    if (!pay || pay.user_id !== uid) throw new DomainError("Payment not found");
    const evSnap = await tx.get(ref(C.events, pay.event_id));
    const ev = evSnap.data() as Ev;
    const eventLockRef = ref(C.txnLocks, `${pay.event_id}_${txn}`);
    const orgLockRef = ref(C.txnLocks, `org_${pay.org_id}_${txn}`);
    const [eventLock, orgLock] = await Promise.all([tx.get(eventLockRef), tx.get(orgLockRef)]);

    if (!["pending", "rejected", "failed"].includes(pay.status)) throw new DomainError("This payment can no longer be edited");
    if (!isRegistrationOpenStatus(ev.status)) throw new DomainError("Collection is closed. Ask the organizer to reconcile your payment");
    if (!TXN.test(txn)) throw new DomainError("Enter the UPI transaction reference (6-32 letters or digits)");
    if (proofPath && !proofPath.startsWith(`proofs/${pay.org_id}/${pay.id}/`)) throw new DomainError("Invalid proof file path");

    if (eventLock.exists && eventLock.data()?.payment_id !== pay.id) {
      return { ok: false as const, scope: "event" as const, org: pay.org_id, event: pay.event_id, pay: pay.id };
    }
    if (orgLock.exists && orgLock.data()?.payment_id !== pay.id) {
      return { ok: false as const, scope: "organization" as const, org: pay.org_id, event: pay.event_id, pay: pay.id };
    }

    const t = nowIso();
    const nextProof = proofPath ?? pay.proof_path ?? null;
    tx.set(eventLockRef, { payment_id: pay.id, org_id: pay.org_id, event_id: pay.event_id, created_at: t });
    tx.set(orgLockRef, { payment_id: pay.id, org_id: pay.org_id, event_id: pay.event_id, created_at: t });
    tx.update(ref(C.payments, pay.id), {
      status: "awaiting_verification",
      upi_txn_ref: txn,
      proof_path: nextProof,
      submitted_at: t,
      rejection_reason: null,
      submission_history: appendHistory(pay, {
        action: "submitted",
        actor_id: uid,
        timestamp: t,
        upi_txn_ref: txn,
        proof_path: nextProof,
      }),
    });
    writeAudit(tx, {
      orgId: pay.org_id,
      eventId: pay.event_id,
      actorId: uid,
      action: "payment.submitted",
      entityType: "payment",
      entityId: pay.id,
      previousState: { status: pay.status },
      newState: { status: "awaiting_verification" },
      details: { payment: pay.id },
    });
    pendingNotifs.push({
      type: "set",
      ref: ref(C.notifications, newId()),
      data: {
        org_id: pay.org_id,
        event_id: pay.event_id,
        user_id: uid,
        type: "payment_submitted_user",
        title: "Payment submitted",
        body: `Your reference ${txn} for ${ev.dish_name} was submitted and is awaiting verification.`,
        link: `/pay/${pay.id}`,
        read_at: null,
        created_at: t,
      },
    });
    if (ev.organizer_id && ev.organizer_id !== uid) {
      pendingNotifs.push({
        type: "set",
        ref: ref(C.notifications, newId()),
        data: {
          org_id: pay.org_id,
          event_id: pay.event_id,
          user_id: ev.organizer_id,
          type: "payment_submitted",
          title: "Payment to verify",
          body: `${pay.reference} — ${pay.currency} ${pay.amount}`,
          link: `/events/${pay.event_id}/payments`,
          read_at: null,
          created_at: t,
        },
      });
    }
    return { ok: true as const };
  });

  if (!result.ok) {
    await ref(C.activity, newId()).set({
      org_id: result.org,
      event_id: result.event,
      actor_id: uid,
      action: "payment.duplicate_attempt",
      entity_type: "payment",
      entity_id: result.pay,
      details: { payment: result.pay, txn, scope: result.scope },
      created_at: nowIso(),
    });
    return {
      ok: false,
      error:
        result.scope === "organization"
          ? "This transaction reference was already used for another payment in your organization"
          : "This transaction reference was already used for this event",
    };
  }
  if (pendingNotifs.length > 0) await commitInChunks(pendingNotifs);
  return { ok: true };
}

async function loadPaymentForManager(actor: string, paymentId: string) {
  const pay = await getById<Pay>(C.payments, paymentId);
  if (!pay) throw new DomainError("Payment not found");
  await assertCapability(pay.org_id, actor, "payment.verify");
  const ev = (await getById<Ev>(C.events, pay.event_id))!;
  return { pay, ev };
}

export async function verifyPayment(actor: string, paymentId: string): Promise<void> {
  const { pay, ev } = await loadPaymentForManager(actor, paymentId);
  if (pay.user_id === actor && (await getRole(pay.org_id, actor)) !== "admin" && !(await isSuperAdmin(actor))) {
    throw new DomainError("Ask another organizer to verify your own payment");
  }
  if (ev.status === "cancelled") throw new DomainError("This event was cancelled");
  if (!["pending", "awaiting_verification", "rejected", "failed", "expired"].includes(pay.status)) {
    throw new DomainError(`Payment is already ${pay.status.replaceAll("_", " ")}`);
  }
  const b = db().batch();
  const t = nowIso();
  b.update(ref(C.payments, paymentId), {
    status: "paid",
    verified_by: actor,
    verified_at: t,
    rejection_reason: null,
    submission_history: appendHistory(pay, {
      action: "verified",
      actor_id: actor,
      timestamp: t,
      upi_txn_ref: pay.upi_txn_ref,
    }),
  });
  writeAudit(b, {
    orgId: pay.org_id,
    eventId: pay.event_id,
    actorId: actor,
    action: "payment.verified",
    entityType: "payment",
    entityId: paymentId,
    previousState: { status: pay.status },
    newState: { status: "paid" },
    details: { payment: paymentId },
  });
  b.set(ref(C.notifications, newId()), {
    org_id: pay.org_id,
    event_id: pay.event_id,
    user_id: pay.user_id,
    type: "payment_verified",
    title: "Payment confirmed",
    body: `Your ${pay.currency} ${pay.amount} for ${ev.dish_name} is confirmed. See you at ${ev.location}.`,
    link: `/pay/${paymentId}`,
    read_at: null,
    created_at: t,
  });
  await b.commit();
}

export async function rejectPayment(actor: string, paymentId: string, reason: string, isResubmissionRequest = false): Promise<void> {
  const { pay } = await loadPaymentForManager(actor, paymentId);
  if (!["awaiting_verification", "pending"].includes(pay.status)) throw new DomainError("Only unverified payments can be rejected");
  if (reason.trim().length < 3) throw new DomainError("Give a short reason");
  const cleanReason = reason.trim();
  const b = db().batch();
  const t = nowIso();
  b.update(ref(C.payments, paymentId), {
    status: "rejected",
    rejection_reason: cleanReason,
    upi_txn_ref: null,
    submission_history: appendHistory(pay, {
      action: isResubmissionRequest ? "resubmission_requested" : "rejected",
      actor_id: actor,
      timestamp: t,
      upi_txn_ref: pay.upi_txn_ref,
      note: cleanReason,
    }),
  });
  if (pay.upi_txn_ref) {
    b.delete(ref(C.txnLocks, `${pay.event_id}_${pay.upi_txn_ref}`));
    b.delete(ref(C.txnLocks, `org_${pay.org_id}_${pay.upi_txn_ref}`));
  }
  writeAudit(b, {
    orgId: pay.org_id,
    eventId: pay.event_id,
    actorId: actor,
    action: isResubmissionRequest ? "payment.resubmission_requested" : "payment.rejected",
    entityType: "payment",
    entityId: paymentId,
    previousState: { status: pay.status },
    newState: { status: "rejected" },
    reason: cleanReason,
    details: { payment: paymentId, reason: cleanReason },
  });
  b.set(ref(C.notifications, newId()), {
    org_id: pay.org_id,
    event_id: pay.event_id,
    user_id: pay.user_id,
    type: isResubmissionRequest ? "payment_resubmission_requested" : "payment_rejected",
    title: isResubmissionRequest ? "Payment resubmission requested" : "Payment rejected",
    body: `${cleanReason} — resubmit your transaction reference from the payment page.`,
    link: `/pay/${paymentId}`,
    read_at: null,
    created_at: t,
  });
  await b.commit();
}

export async function requestRefund(actor: string, paymentId: string, amount: number, reason: string): Promise<string> {
  const { pay, ev } = await loadPaymentForManager(actor, paymentId);
  if (pay.status !== "paid") throw new DomainError("Only paid payments can be refunded");
  if (amount <= 0 || amount > Number(pay.amount)) throw new DomainError("Refund amount must be between 0 and paid amount");
  if (reason.trim().length < 3) throw new DomainError("Provide a refund reason");

  const existing = (await listWhere<RefundRecord>(C.refunds, ["payment_id", paymentId])).find((r) =>
    ["requested", "approved", "processing", "completed"].includes(r.status),
  );
  if (existing) throw new DomainError("A refund request already exists for this payment");

  const refundId = newId();
  const t = nowIso();
  const cleanReason = reason.trim();
  const b = db().batch();
  b.set(ref(C.refunds, refundId), {
    org_id: pay.org_id,
    event_id: pay.event_id,
    payment_id: paymentId,
    user_id: pay.user_id,
    amount,
    currency: pay.currency,
    reason: cleanReason,
    mode: "manual",
    status: "requested",
    requested_by: actor,
    approved_by: null,
    processed_by: null,
    payment_reference: pay.reference,
    refund_reference: null,
    failure_reason: null,
    created_at: t,
    updated_at: t,
    completed_at: null,
  });
  b.update(ref(C.payments, paymentId), {
    submission_history: appendHistory(pay, {
      action: "refund_requested",
      actor_id: actor,
      timestamp: t,
      note: `${pay.currency} ${amount} — ${cleanReason}`,
    }),
  });
  writeAudit(b, {
    orgId: pay.org_id,
    eventId: pay.event_id,
    actorId: actor,
    action: "refund.requested",
    entityType: "refund",
    entityId: refundId,
    newState: { status: "requested", amount, payment_id: paymentId },
    reason: cleanReason,
  });
  b.set(ref(C.notifications, newId()), {
    org_id: pay.org_id,
    event_id: pay.event_id,
    user_id: pay.user_id,
    type: "refund_initiated",
    title: "Refund initiated",
    body: `A refund of ${pay.currency} ${amount} for ${ev.dish_name} was requested (${cleanReason}).`,
    link: `/pay/${paymentId}`,
    read_at: null,
    created_at: t,
  });
  await b.commit();
  return refundId;
}

export async function approveRefund(actor: string, refundId: string): Promise<void> {
  const r = await getById<RefundRecord>(C.refunds, refundId);
  if (!r) throw new DomainError("Refund not found");
  await assertApprovalRole(r.org_id, actor, "refund_approval_roles");
  if (r.status !== "requested") throw new DomainError("Only requested refunds can be approved");
  const t = nowIso();
  const b = db().batch();
  b.update(ref(C.refunds, refundId), { status: "approved", approved_by: actor, updated_at: t });
  writeAudit(b, {
    orgId: r.org_id,
    eventId: r.event_id,
    actorId: actor,
    action: "refund.approved",
    entityType: "refund",
    entityId: refundId,
    previousState: { status: r.status },
    newState: { status: "approved" },
  });
  await b.commit();
}

export async function rejectRefund(actor: string, refundId: string, reason: string): Promise<void> {
  const r = await getById<RefundRecord>(C.refunds, refundId);
  if (!r) throw new DomainError("Refund not found");
  await assertApprovalRole(r.org_id, actor, "refund_approval_roles");
  if (!["requested", "approved"].includes(r.status)) throw new DomainError("This refund can no longer be rejected");
  if (reason.trim().length < 3) throw new DomainError("Provide a rejection reason");
  const t = nowIso();
  const b = db().batch();
  b.update(ref(C.refunds, refundId), { status: "rejected", failure_reason: reason.trim(), updated_at: t });
  writeAudit(b, {
    orgId: r.org_id,
    eventId: r.event_id,
    actorId: actor,
    action: "refund.rejected",
    entityType: "refund",
    entityId: refundId,
    previousState: { status: r.status },
    newState: { status: "rejected" },
    reason: reason.trim(),
  });
  await b.commit();
}

export async function processRefund(actor: string, refundId: string): Promise<void> {
  const r = await getById<RefundRecord>(C.refunds, refundId);
  if (!r) throw new DomainError("Refund not found");
  await assertCapability(r.org_id, actor, "reimbursement.process");
  if (r.status !== "approved") throw new DomainError("Approve the refund before processing");
  const t = nowIso();
  const b = db().batch();
  b.update(ref(C.refunds, refundId), { status: "processing", processed_by: actor, updated_at: t });
  writeAudit(b, {
    orgId: r.org_id,
    eventId: r.event_id,
    actorId: actor,
    action: "refund.processing",
    entityType: "refund",
    entityId: refundId,
    previousState: { status: r.status },
    newState: { status: "processing" },
  });
  await b.commit();
}

export async function completeRefund(actor: string, refundId: string, refundReference: string): Promise<void> {
  const r = await getById<RefundRecord>(C.refunds, refundId);
  if (!r) throw new DomainError("Refund not found");
  await assertCapability(r.org_id, actor, "reimbursement.process");
  if (!["approved", "processing"].includes(r.status)) throw new DomainError("Refund must be approved or processing before completion");
  if (refundReference.trim().length < 3) throw new DomainError("Enter a refund reference");
  const pay = await getById<Pay>(C.payments, r.payment_id);
  if (!pay) throw new DomainError("Payment not found");

  const t = nowIso();
  const cleanRef = refundReference.trim();
  const b = db().batch();
  b.update(ref(C.refunds, refundId), {
    status: "completed",
    processed_by: r.processed_by ?? actor,
    refund_reference: cleanRef,
    updated_at: t,
    completed_at: t,
  });
  b.update(ref(C.payments, r.payment_id), {
    status: "refunded",
    submission_history: appendHistory(pay, {
      action: "refunded",
      actor_id: actor,
      timestamp: t,
      upi_txn_ref: cleanRef,
      note: r.reason,
    }),
  });
  writeAudit(b, {
    orgId: r.org_id,
    eventId: r.event_id,
    actorId: actor,
    action: "refund.completed",
    entityType: "refund",
    entityId: refundId,
    previousState: { status: r.status },
    newState: { status: "completed", refund_reference: cleanRef },
  });
  b.set(ref(C.notifications, newId()), {
    org_id: r.org_id,
    event_id: r.event_id,
    user_id: r.user_id,
    type: "refund_completed",
    title: "Refund completed",
    body: `Your manual refund of ${r.currency} ${r.amount} has been marked completed (Ref: ${cleanRef}).`,
    link: `/pay/${r.payment_id}`,
    read_at: null,
    created_at: t,
  });
  await b.commit();
}

export async function failRefund(actor: string, refundId: string, reason: string): Promise<void> {
  const r = await getById<RefundRecord>(C.refunds, refundId);
  if (!r) throw new DomainError("Refund not found");
  await assertCapability(r.org_id, actor, "reimbursement.process");
  if (r.status !== "processing") throw new DomainError("Only processing refunds can be marked failed");
  if (reason.trim().length < 3) throw new DomainError("Provide a failure reason");
  const t = nowIso();
  const b = db().batch();
  b.update(ref(C.refunds, refundId), { status: "failed", failure_reason: reason.trim(), updated_at: t });
  writeAudit(b, {
    orgId: r.org_id,
    eventId: r.event_id,
    actorId: actor,
    action: "refund.failed",
    entityType: "refund",
    entityId: refundId,
    previousState: { status: r.status },
    newState: { status: "failed" },
    reason: reason.trim(),
  });
  await b.commit();
}

/** Direct manual refund shortcut (creates an independent RefundRecord and marks payment refunded). */
export async function refundPayment(actor: string, paymentId: string, reason = "Manual refund"): Promise<void> {
  const { pay } = await loadPaymentForManager(actor, paymentId);
  await assertApprovalRole(pay.org_id, actor, "refund_approval_roles");
  if (pay.status !== "paid") throw new DomainError("Only paid payments can be marked refunded");
  const refundId = newId();
  const t = nowIso();
  const cleanReason = reason.trim() || "Manual refund";
  const b = db().batch();
  b.set(ref(C.refunds, refundId), {
    org_id: pay.org_id,
    event_id: pay.event_id,
    payment_id: paymentId,
    user_id: pay.user_id,
    amount: Number(pay.amount),
    currency: pay.currency,
    reason: cleanReason,
    mode: "manual",
    status: "completed",
    requested_by: actor,
    approved_by: actor,
    processed_by: actor,
    payment_reference: pay.reference,
    refund_reference: `MANUAL-${refundId.slice(0, 8).toUpperCase()}`,
    failure_reason: null,
    created_at: t,
    updated_at: t,
    completed_at: t,
  });
  b.update(ref(C.payments, paymentId), {
    status: "refunded",
    submission_history: appendHistory(pay, {
      action: "refunded",
      actor_id: actor,
      timestamp: t,
      note: cleanReason,
    }),
  });
  writeAudit(b, {
    orgId: pay.org_id,
    eventId: pay.event_id,
    actorId: actor,
    action: "payment.refunded",
    entityType: "payment",
    entityId: paymentId,
    previousState: { status: pay.status },
    newState: { status: "refunded" },
    reason: cleanReason,
    details: { payment: paymentId, refund_id: refundId },
  });
  b.set(ref(C.notifications, newId()), {
    org_id: pay.org_id,
    event_id: pay.event_id,
    user_id: pay.user_id,
    type: "refund_completed",
    title: "Refund completed",
    body: `Your manual refund of ${pay.currency} ${pay.amount} has been recorded.`,
    link: `/pay/${paymentId}`,
    read_at: null,
    created_at: t,
  });
  await b.commit();
}

/** Called only by the signed webhook route. Idempotent on the provider's event id. */
export async function applyProviderPayment(
  eventId: string,
  reference: string,
  amount: number,
  currency: string,
  provider: string,
  txnRaw: string,
): Promise<{ ok: boolean; error?: string; duplicate?: boolean }> {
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
    const orgLockRef = ref(C.txnLocks, `org_${pay.org_id}_${txn}`);
    const [lock, orgLock] = await Promise.all([tx.get(lockRef), tx.get(orgLockRef)]);
    if ((lock.exists && lock.data()?.payment_id !== pay.id) || (orgLock.exists && orgLock.data()?.payment_id !== pay.id)) {
      return { ok: false, error: "duplicate_transaction" };
    }
    const t = nowIso();
    tx.set(lockRef, { payment_id: pay.id, org_id: pay.org_id, event_id: pay.event_id, created_at: t });
    tx.set(orgLockRef, { payment_id: pay.id, org_id: pay.org_id, event_id: pay.event_id, created_at: t });
    tx.update(ref(C.payments, pay.id), {
      status: "paid",
      upi_txn_ref: txn,
      provider,
      verified_at: t,
      verified_by: null,
      submission_history: appendHistory(pay, {
        action: "provider_verified",
        actor_id: null,
        timestamp: t,
        upi_txn_ref: txn,
        note: `Provider: ${provider}`,
      }),
    });
    writeAudit(tx, {
      orgId: pay.org_id,
      eventId: pay.event_id,
      actorId: null,
      action: "payment.verified_by_provider",
      entityType: "payment",
      entityId: pay.id,
      previousState: { status: pay.status },
      newState: { status: "paid" },
      details: { payment: pay.id, provider, webhook_event: eventId },
    });
    tx.set(ref(C.notifications, newId()), {
      org_id: pay.org_id,
      event_id: pay.event_id,
      user_id: pay.user_id,
      type: "payment_verified",
      title: "Payment confirmed",
      body: `Your payment ${pay.reference} was confirmed.`,
      link: `/pay/${pay.id}`,
      read_at: null,
      created_at: t,
    });
    return { ok: true };
  });
}

export async function sendDeadlineReminders(lookaheadHours = 24): Promise<number> {
  let total = 0;
  const open = await listWhere<Ev>(C.events, ["status", "open_for_joining"]);
  const now = Date.now();
  const maxWindow = lookaheadHours * 3600_000;

  for (const ev of open) {
    const d = new Date(ev.collection_deadline).getTime();
    if (d < now || d > now + maxWindow) continue;
    const org = await getById<Organization>(C.orgs, ev.org_id);
    if (org?.notification_preferences?.event_reminders === false) continue;
    const logs = await listWhere<{ action: string }>(C.activity, ["event_id", ev.id], ["action", "reminder.deadline"]);
    if (logs.length) continue;
    const pays = await listWhere<Payment>(C.payments, ["event_id", ev.id]);
    const users = uniq(pays.filter((p) => ["pending", "rejected"].includes(p.status)).map((p) => p.user_id));
    const ops: BatchOp[] = [
      ...buildNotificationOps(
        ev.org_id,
        ev.id,
        users,
        "deadline_approaching",
        "Payment deadline soon",
        `Pay for ${ev.dish_name} before the collection closes.`,
        `/events/${ev.id}`,
      ),
      {
        type: "set",
        ref: ref(C.activity, newId()),
        data: {
          org_id: ev.org_id,
          event_id: ev.id,
          actor_id: null,
          action: "reminder.deadline",
          entity_type: "event",
          entity_id: ev.id,
          details: { count: users.length },
          created_at: nowIso(),
        },
      },
    ];
    await commitInChunks(ops);
    total += users.length;
  }
  return total;
}

// ------------------------------------------------------------------ public invitation card
export async function getPublicEvent(token: string) {
  const ev = (await listWhere<Ev>(C.events, ["share_token", token]))[0];
  if (!ev || ["draft", "pending_approval"].includes(ev.status)) return null;
  const org = await getById<{ name: string; timezone: string }>(C.orgs, ev.org_id);
  return {
    id: ev.id,
    title: ev.title,
    dish_name: ev.dish_name,
    dish_description: ev.dish_description,
    dish_photo_path: ev.dish_photo_path,
    event_date: ev.event_date,
    contribution_amount: ev.contribution_amount,
    currency: ev.currency,
    collection_deadline: ev.collection_deadline,
    serving_time: ev.serving_time,
    location: ev.location,
    status: ev.status,
    is_free: Boolean(ev.is_free),
    org_name: org?.name ?? "",
    visibility: ev.visibility,
    timezone: org?.timezone ?? "Asia/Kolkata",
  };
}

// ------------------------------------------------------------------ inventory, recipes, purchasing & checklists
export async function upsertIngredient(
  actor: string,
  orgId: string,
  input: {
    id?: string;
    name: string;
    category: string;
    unit: UnitOfMeasure;
    available_qty: number;
    min_stock_level: number;
    estimated_unit_price: number;
    supplier?: string | null;
  },
): Promise<string> {
  await assertCapability(orgId, actor, "inventory.manage");
  const t = nowIso();
  const id = input.id ?? newId();
  const prev = input.id ? await getById<IngredientRecord>(C.ingredients, input.id) : null;
  if (prev && prev.org_id !== orgId) throw new DomainError("Ingredient not found");

  const b = db().batch();
  b.set(ref(C.ingredients, id), {
    org_id: orgId,
    name: input.name.trim(),
    category: input.category.trim(),
    unit: input.unit,
    available_qty: Math.max(0, input.available_qty),
    min_stock_level: Math.max(0, input.min_stock_level),
    estimated_unit_price: Math.max(0, input.estimated_unit_price),
    supplier: input.supplier?.trim() || null,
    updated_at: t,
    created_at: prev?.created_at ?? t,
  });
  writeAudit(b, {
    orgId,
    actorId: actor,
    action: prev ? "inventory.updated" : "inventory.created",
    entityType: "ingredient",
    entityId: id,
    previousState: prev ? { available_qty: prev.available_qty, unit: prev.unit } : null,
    newState: { name: input.name.trim(), available_qty: input.available_qty, unit: input.unit },
  });
  await b.commit();
  return id;
}

export async function createRecipe(
  actor: string,
  orgId: string,
  input: {
    name: string;
    category: string;
    servings: number;
    prep_time_minutes: number;
    instructions?: string | null;
    ingredients: RecipeIngredient[];
  },
): Promise<string> {
  await assertCapability(orgId, actor, "inventory.manage");
  const id = newId();
  const b = db().batch();
  b.set(ref(C.recipes, id), {
    org_id: orgId,
    name: input.name.trim(),
    category: input.category.trim(),
    servings: input.servings,
    prep_time_minutes: input.prep_time_minutes,
    instructions: input.instructions?.trim() || null,
    ingredients: input.ingredients,
    created_by: actor,
    created_at: nowIso(),
  });
  writeAudit(b, {
    orgId,
    actorId: actor,
    action: "recipe.created",
    entityType: "recipe",
    entityId: id,
    newState: { name: input.name.trim(), servings: input.servings },
  });
  await b.commit();
  return id;
}

export async function deleteRecipe(actor: string, orgId: string, recipeId: string): Promise<void> {
  await assertCapability(orgId, actor, "inventory.manage");
  const rRef = ref(C.recipes, recipeId);
  const snap = await rRef.get();
  if (!snap.exists || snap.data()?.org_id !== orgId) return;
  await rRef.delete();
}

export async function applyRecipeToEvent(
  actor: string,
  eventId: string,
  recipeId: string,
  targetServings: number,
): Promise<number> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) throw new DomainError("Event not found");
  await assertCapability(ev.org_id, actor, "food.plan");
  const recipe = await getById<RecipeTemplate>(C.recipes, recipeId);
  if (!recipe || recipe.org_id !== ev.org_id) throw new DomainError("Recipe not found");

  const inventory = await listWhere<IngredientRecord>(C.ingredients, ["org_id", ev.org_id]);
  const invById = new Map(inventory.map((i) => [i.id, i]));
  const invByName = new Map(inventory.map((i) => [i.name.toLowerCase(), i]));

  const t = nowIso();
  const ops: BatchOp[] = [];
  for (const ing of recipe.ingredients) {
    const calculatedQty = scaleQuantity(ing.quantity, recipe.servings, targetServings);
    const inv = (ing.ingredient_id ? invById.get(ing.ingredient_id) : null) ?? invByName.get(ing.name.toLowerCase()) ?? null;
    const { availableInReqUnit, shortageQty } = inv
      ? computeShortage(calculatedQty, ing.unit, inv.available_qty, inv.unit)
      : { availableInReqUnit: 0, shortageQty: calculatedQty };

    const estCost = inv ? Math.round(shortageQty * inv.estimated_unit_price * 100) / 100 : 0;
    ops.push({
      type: "set",
      ref: ref(C.purchaseItems, newId()),
      data: {
        org_id: ev.org_id,
        event_id: eventId,
        ingredient_id: inv?.id ?? ing.ingredient_id ?? null,
        ingredient_name: ing.name,
        unit: ing.unit,
        calculated_qty: calculatedQty,
        approved_qty: calculatedQty,
        available_qty: availableInReqUnit,
        shortage_qty: shortageQty,
        estimated_cost: estCost,
        actual_cost: null,
        supplier: inv?.supplier ?? null,
        status: "planned" satisfies PurchaseStatus,
        purchase_date: null,
        created_at: t,
      } satisfies Omit<PurchaseItem, "id">,
    });
  }

  ops.push({
    type: "set",
    ref: ref(C.activity, newId()),
    data: {
      org_id: ev.org_id,
      event_id: eventId,
      actor_id: actor,
      action: "recipe.applied",
      entityType: "event",
      entityId: eventId,
      details: { recipe_id: recipeId, recipe_name: recipe.name, target_servings: targetServings },
      created_at: t,
    },
  });
  await commitInChunks(ops);
  return recipe.ingredients.length;
}

export async function updatePurchaseItem(
  actor: string,
  eventId: string,
  itemId: string,
  patch: {
    approved_qty?: number;
    status: PurchaseStatus;
    actual_cost?: number | null;
    supplier?: string | null;
    purchase_date?: string | null;
  },
): Promise<void> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) throw new DomainError("Event not found");
  await assertCapability(ev.org_id, actor, "food.plan");
  const item = await getById<PurchaseItem>(C.purchaseItems, itemId);
  if (!item || item.event_id !== eventId) throw new DomainError("Purchase item not found");

  const nextApproved = patch.approved_qty !== undefined ? Math.max(0, patch.approved_qty) : item.approved_qty;
  const nextShortage = Math.max(0, Math.round((nextApproved - item.available_qty) * 100) / 100);

  const b = db().batch();
  b.update(ref(C.purchaseItems, itemId), {
    approved_qty: nextApproved,
    shortage_qty: nextShortage,
    status: patch.status,
    actual_cost: patch.actual_cost ?? item.actual_cost ?? null,
    supplier: patch.supplier ?? item.supplier ?? null,
    purchase_date: patch.purchase_date ?? item.purchase_date ?? null,
  });
  writeAudit(b, {
    orgId: ev.org_id,
    eventId,
    actorId: actor,
    action: `purchase.${patch.status}`,
    entityType: "purchase_item",
    entityId: itemId,
    previousState: { status: item.status, approved_qty: item.approved_qty },
    newState: { status: patch.status, approved_qty: nextApproved, actual_cost: patch.actual_cost ?? null },
  });
  await b.commit();
}

export async function updatePrepTaskStatus(
  actor: string,
  eventId: string,
  taskId: string,
  status: PrepTaskStatus,
  meta?: { assigned_to?: string | null; due_date?: string | null; priority?: PrepTaskPriority },
): Promise<void> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) throw new DomainError("Event not found");
  await assertCapability(ev.org_id, actor, "food.plan");
  const task = await getById<PrepTask & { org_id?: string }>(C.prepTasks, taskId);
  if (!task || task.event_id !== eventId) throw new DomainError("Task not found");

  const b = db().batch();
  b.update(ref(C.prepTasks, taskId), {
    status,
    is_done: status === "completed",
    ...(meta?.assigned_to !== undefined ? { assigned_to: meta.assigned_to } : {}),
    ...(meta?.due_date !== undefined ? { due_date: meta.due_date } : {}),
    ...(meta?.priority !== undefined ? { priority: meta.priority } : {}),
  });
  writeAudit(b, {
    orgId: ev.org_id,
    eventId,
    actorId: actor,
    action: "prep_task.updated",
    entityType: "prep_task",
    entityId: taskId,
    previousState: { status: task.status ?? (task.is_done ? "completed" : "not_started") },
    newState: { status },
  });
  await b.commit();
}

const DEFAULT_CHECKLISTS: { category: PrepChecklistCategory; title: string; mandatory: boolean }[] = [
  { category: "ingredient_prep", title: "All ingredients washed, weighed, and prepped", mandatory: true },
  { category: "hygiene", title: "Cooking surface sanitized and gloves/hairnets worn", mandatory: true },
  { category: "cooking", title: "Cooking completed to safe serving temperature", mandatory: true },
  { category: "quality_inspection", title: "Taste, portion size, and allergen separation verified", mandatory: true },
  { category: "packaging", title: "Portions packed with dietary/allergy labels", mandatory: false },
  { category: "serving_setup", title: "Serving counter, plates, and napkins arranged", mandatory: false },
  { category: "distribution_readiness", title: "Confirmed participant list ready for check-in", mandatory: true },
];

export async function seedDefaultChecklists(actor: string, eventId: string): Promise<number> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) throw new DomainError("Event not found");
  await assertCapability(ev.org_id, actor, "food.plan");
  const existing = await listWhere<PrepChecklistItem>(C.prepChecklists, ["event_id", eventId]);
  if (existing.length > 0) return 0;

  const ops: BatchOp[] = DEFAULT_CHECKLISTS.map((item) => ({
    type: "set",
    ref: ref(C.prepChecklists, newId()),
    data: {
      org_id: ev.org_id,
      event_id: eventId,
      category: item.category,
      title: item.title,
      mandatory: item.mandatory,
      is_done: false,
      completed_by: null,
      completed_at: null,
    } satisfies Omit<PrepChecklistItem, "id">,
  }));
  await commitInChunks(ops);
  return ops.length;
}

export async function addChecklistItem(
  actor: string,
  eventId: string,
  category: PrepChecklistCategory,
  title: string,
  mandatory: boolean,
): Promise<string> {
  const ev = await getById<Ev>(C.events, eventId);
  if (!ev) throw new DomainError("Event not found");
  await assertCapability(ev.org_id, actor, "food.plan");
  const id = newId();
  await ref(C.prepChecklists, id).set({
    org_id: ev.org_id,
    event_id: eventId,
    category,
    title: title.trim(),
    mandatory,
    is_done: false,
    completed_by: null,
    completed_at: null,
  });
  return id;
}

export async function toggleChecklistItem(actor: string, itemId: string, done: boolean): Promise<void> {
  const item = await getById<PrepChecklistItem>(C.prepChecklists, itemId);
  if (!item) throw new DomainError("Checklist item not found");
  await assertCapability(item.org_id, actor, "task.assign");
  await ref(C.prepChecklists, itemId).update({
    is_done: done,
    completed_by: done ? actor : null,
    completed_at: done ? nowIso() : null,
  });
}

// ------------------------------------------------------------------ expenses & reimbursements
export async function addExpenseCategory(actor: string, orgId: string, name: string): Promise<string> {
  await assertCapability(orgId, actor, "org.settings");
  const clean = name.trim();
  const slug = clean.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  if (!slug) throw new DomainError("Invalid category name");
  const id = newId();
  await ref(C.expenseCategories, id).set({ org_id: orgId, name: clean, slug, created_at: nowIso() });
  return id;
}

export async function deleteExpenseCategory(actor: string, orgId: string, categoryId: string): Promise<void> {
  await assertCapability(orgId, actor, "org.settings");
  const cRef = ref(C.expenseCategories, categoryId);
  const snap = await cRef.get();
  if (snap.exists && snap.data()?.org_id === orgId) await cRef.delete();
}

export async function createExpenseRecord(
  actor: string,
  orgId: string,
  input: {
    event_id: string;
    category: string;
    description: string;
    amount: number;
    purchase_date: string;
    payment_method: "upi" | "cash" | "card" | "bank_transfer";
    paid_by: string | null;
    notes?: string | null;
    attachments?: { path: string; name: string }[];
    asDraft?: boolean;
  },
): Promise<string> {
  await assertCapability(orgId, actor, "inventory.manage");
  const ev = await getById<Ev>(C.events, input.event_id);
  if (!ev || ev.org_id !== orgId) throw new DomainError("Event not found");

  const id = newId();
  const t = nowIso();
  const approvalStatus: ExpenseApprovalStatus = input.asDraft ? "draft" : "pending_approval";
  const entry: ExpenseHistoryEntry = {
    action: "created",
    actor_id: actor,
    timestamp: t,
    new_amount: input.amount,
    note: input.asDraft ? "Saved as draft" : "Submitted for approval",
  };

  const b = db().batch();
  b.set(ref(C.expenses, id), {
    org_id: orgId,
    event_id: input.event_id,
    category: input.category,
    description: input.description,
    amount: input.amount,
    approved_amount: null,
    reimbursed_amount: 0,
    purchase_date: input.purchase_date,
    payment_method: input.payment_method,
    paid_by: input.paid_by,
    created_by: actor,
    notes: input.notes ?? null,
    approval_status: approvalStatus,
    payment_status: "unpaid" satisfies ExpensePaymentStatus,
    approved_by: null,
    approved_at: null,
    rejection_reason: null,
    reimbursement_date: null,
    reimbursement_reference: null,
    history: [entry],
    attachments: input.attachments ?? [],
    created_at: t,
  });
  writeAudit(b, {
    orgId,
    eventId: input.event_id,
    actorId: actor,
    action: "expense.created",
    entityType: "expense",
    entityId: id,
    newState: { category: input.category, amount: input.amount, approval_status: approvalStatus },
  });
  await b.commit();
  return id;
}

export async function editExpenseRecord(
  actor: string,
  orgId: string,
  expenseId: string,
  patch: {
    category: string;
    description: string;
    amount: number;
    purchase_date: string;
    payment_method: "upi" | "cash" | "card" | "bank_transfer";
    paid_by: string | null;
    notes?: string | null;
  },
): Promise<void> {
  const role = await assertCapability(orgId, actor, "expense.create");
  const exp = await getById<Expense>(C.expenses, expenseId);
  if (!exp || exp.org_id !== orgId) throw new DomainError("Expense not found");

  const status = exp.approval_status ?? "approved";
  if (status === "paid" || exp.payment_status === "paid") {
    throw new DomainError("Settled expenses cannot be edited");
  }
  if (status === "approved" && role !== "admin" && role !== "super") {
    throw new DomainError("Only organization admins can edit approved expenses");
  }

  const t = nowIso();
  const entry: ExpenseHistoryEntry = {
    action: "edited",
    actor_id: actor,
    timestamp: t,
    previous_amount: exp.amount,
    new_amount: patch.amount,
    note: `Updated from ${exp.amount} to ${patch.amount}`,
  };

  const b = db().batch();
  b.update(ref(C.expenses, expenseId), {
    ...patch,
    notes: patch.notes ?? null,
    history: [...(exp.history ?? []).slice(-19), entry],
  });
  writeAudit(b, {
    orgId,
    eventId: exp.event_id,
    actorId: actor,
    action: "expense.updated",
    entityType: "expense",
    entityId: expenseId,
    previousState: { amount: exp.amount, category: exp.category, description: exp.description },
    newState: { amount: patch.amount, category: patch.category, description: patch.description },
  });
  await b.commit();
}

export async function submitExpenseForApproval(actor: string, orgId: string, expenseId: string): Promise<void> {
  await assertCapability(orgId, actor, "expense.create");
  const exp = await getById<Expense>(C.expenses, expenseId);
  if (!exp || exp.org_id !== orgId) throw new DomainError("Expense not found");
  const status = exp.approval_status ?? "draft";
  if (!["draft", "rejected"].includes(status)) throw new DomainError("Only draft or rejected expenses can be submitted");
  const t = nowIso();
  const b = db().batch();
  b.update(ref(C.expenses, expenseId), {
    approval_status: "pending_approval",
    rejection_reason: null,
    history: [...(exp.history ?? []).slice(-19), { action: "submitted", actor_id: actor, timestamp: t }],
  });
  writeAudit(b, {
    orgId,
    eventId: exp.event_id,
    actorId: actor,
    action: "expense.submitted",
    entityType: "expense",
    entityId: expenseId,
    previousState: { approval_status: status },
    newState: { approval_status: "pending_approval" },
  });
  await b.commit();
}

export async function approveExpense(actor: string, orgId: string, expenseId: string): Promise<void> {
  await assertApprovalRole(orgId, actor, "expense_approval_roles");
  const exp = await getById<Expense>(C.expenses, expenseId);
  if (!exp || exp.org_id !== orgId) throw new DomainError("Expense not found");
  const status = exp.approval_status ?? "pending_approval";
  if (!["draft", "submitted", "pending_approval"].includes(status)) {
    throw new DomainError("Expense is already approved or settled");
  }
  const t = nowIso();
  const b = db().batch();
  b.update(ref(C.expenses, expenseId), {
    approval_status: "approved",
    approved_amount: exp.amount,
    approved_by: actor,
    approved_at: t,
    rejection_reason: null,
    history: [...(exp.history ?? []).slice(-19), { action: "approved", actor_id: actor, timestamp: t, new_amount: exp.amount }],
  });
  writeAudit(b, {
    orgId,
    eventId: exp.event_id,
    actorId: actor,
    action: "expense.approved",
    entityType: "expense",
    entityId: expenseId,
    previousState: { approval_status: status },
    newState: { approval_status: "approved", approved_amount: exp.amount },
  });
  await b.commit();
}

export async function rejectExpense(actor: string, orgId: string, expenseId: string, reason: string): Promise<void> {
  await assertApprovalRole(orgId, actor, "expense_approval_roles");
  const exp = await getById<Expense>(C.expenses, expenseId);
  if (!exp || exp.org_id !== orgId) throw new DomainError("Expense not found");
  if (reason.trim().length < 3) throw new DomainError("Provide a rejection reason");
  const status = exp.approval_status ?? "pending_approval";
  if (!["submitted", "pending_approval", "draft"].includes(status)) {
    throw new DomainError("Only pending or draft expenses can be rejected");
  }
  const cleanReason = reason.trim();
  const t = nowIso();
  const b = db().batch();
  b.update(ref(C.expenses, expenseId), {
    approval_status: "rejected",
    rejection_reason: cleanReason,
    history: [...(exp.history ?? []).slice(-19), { action: "rejected", actor_id: actor, timestamp: t, note: cleanReason }],
  });
  writeAudit(b, {
    orgId,
    eventId: exp.event_id,
    actorId: actor,
    action: "expense.rejected",
    entityType: "expense",
    entityId: expenseId,
    previousState: { approval_status: status },
    newState: { approval_status: "rejected" },
    reason: cleanReason,
  });
  await b.commit();
}

export async function recordReimbursement(
  actor: string,
  orgId: string,
  expenseId: string,
  amount: number,
  reference: string,
  date: string,
): Promise<void> {
  await assertCapability(orgId, actor, "reimbursement.process");
  const exp = await getById<Expense>(C.expenses, expenseId);
  if (!exp || exp.org_id !== orgId) throw new DomainError("Expense not found");
  const status = exp.approval_status ?? "approved";
  if (status !== "approved" && status !== "paid") {
    throw new DomainError("Approve the expense before recording reimbursement");
  }
  const approvedMinor = toMinor(exp.approved_amount ?? exp.amount);
  const prevReimbursedMinor = toMinor(exp.reimbursed_amount ?? 0);
  const addMinor = toMinor(amount);
  if (addMinor <= 0) throw new DomainError("Reimbursement amount must be greater than 0");
  if (prevReimbursedMinor + addMinor > approvedMinor) {
    throw new DomainError("Reimbursement exceeds approved expense amount");
  }

  const nextReimbursedMinor = prevReimbursedMinor + addMinor;
  const isFullyPaid = nextReimbursedMinor >= approvedMinor;
  const nextPaymentStatus: ExpensePaymentStatus = isFullyPaid ? "paid" : "partially_reimbursed";
  const nextApprovalStatus: ExpenseApprovalStatus = isFullyPaid ? "paid" : "approved";
  const t = nowIso();

  const b = db().batch();
  b.update(ref(C.expenses, expenseId), {
    reimbursed_amount: fromMinor(nextReimbursedMinor),
    payment_status: nextPaymentStatus,
    approval_status: nextApprovalStatus,
    reimbursement_date: date,
    reimbursement_reference: reference.trim(),
    history: [
      ...(exp.history ?? []).slice(-19),
      {
        action: "reimbursed",
        actor_id: actor,
        timestamp: t,
        new_amount: amount,
        note: `Ref: ${reference.trim()}`,
      },
    ],
  });
  writeAudit(b, {
    orgId,
    eventId: exp.event_id,
    actorId: actor,
    action: "expense.reimbursed",
    entityType: "expense",
    entityId: expenseId,
    previousState: { reimbursed_amount: fromMinor(prevReimbursedMinor), payment_status: exp.payment_status ?? "unpaid" },
    newState: { reimbursed_amount: fromMinor(nextReimbursedMinor), payment_status: nextPaymentStatus },
    details: { reference: reference.trim(), date },
  });
  await b.commit();
}

// ------------------------------------------------------------------ financial settlement & closure
async function loadEventFinancialInputs(eventId: string) {
  const [ev, pays, refunds, expenses, settlements] = await Promise.all([
    getById<Ev>(C.events, eventId),
    listWhere<Pay>(C.payments, ["event_id", eventId]),
    listWhere<RefundRecord>(C.refunds, ["event_id", eventId]),
    listWhere<Expense>(C.expenses, ["event_id", eventId]),
    listWhere<EventSettlement>(C.settlements, ["event_id", eventId]),
  ]);
  return { ev, pays, refunds, expenses, settlements };
}

export async function saveSettlementReview(
  actor: string,
  eventId: string,
  input: {
    status: Exclude<SettlementStatus, "closed">;
    discrepancies?: string | null;
    notes?: string | null;
    exception_reason?: string | null;
  },
): Promise<EventSettlement> {
  const { ev, pays, refunds, expenses, settlements } = await loadEventFinancialInputs(eventId);
  if (!ev) throw new DomainError("Event not found");
  await assertCapability(ev.org_id, actor, "settlement.manage");

  const sorted = settlements.sort((a, b) => b.version - a.version);
  const latest = sorted[0];
  if (latest?.status === "closed") {
    throw new DomainError("This event settlement is already closed and cannot be modified");
  }

  const evaluation = computeEventSettlement(pays, refunds, expenses);
  const nextVersion = (latest?.version ?? 0) + 1;
  const id = newId();
  const t = nowIso();

  const record: EventSettlement = {
    id,
    org_id: ev.org_id,
    event_id: eventId,
    version: nextVersion,
    status: input.status,
    snapshot: evaluation.metrics,
    discrepancies: input.discrepancies?.trim() || null,
    notes: input.notes?.trim() || null,
    exception_reason: input.exception_reason?.trim() || null,
    reviewed_by: actor,
    approved_by: null,
    closed_at: null,
    created_by: actor,
    created_at: t,
  };

  const b = db().batch();
  b.set(ref(C.settlements, id), record);
  writeAudit(b, {
    orgId: ev.org_id,
    eventId,
    actorId: actor,
    action: "settlement.reviewed",
    entityType: "settlement",
    entityId: id,
    previousState: latest ? { version: latest.version, status: latest.status } : null,
    newState: { version: nextVersion, status: input.status, netCollection: evaluation.metrics.netCollection },
    reason: input.notes ?? null,
  });
  await b.commit();
  return record;
}

export async function finalizeAndCloseSettlement(
  actor: string,
  eventId: string,
  input: {
    discrepancies?: string | null;
    notes?: string | null;
    exception_reason?: string | null;
  } = {},
): Promise<EventSettlement> {
  const { ev, pays, refunds, expenses, settlements } = await loadEventFinancialInputs(eventId);
  if (!ev) throw new DomainError("Event not found");
  await assertApprovalRole(ev.org_id, actor, "settlement_approval_roles");

  const sorted = settlements.sort((a, b) => b.version - a.version);
  const latest = sorted[0];
  if (latest?.status === "closed") {
    throw new DomainError("This event settlement is already closed");
  }

  const evaluation = computeEventSettlement(pays, refunds, expenses);
  if (evaluation.closureBlockers.length > 0) {
    throw new DomainError(`Cannot close settlement yet: ${evaluation.closureBlockers.join("; ")}`);
  }

  const hasDiscrepancies = Boolean(input.discrepancies?.trim());
  if ((evaluation.metrics.outstandingObligations > 0 || hasDiscrepancies) && (input.exception_reason?.trim().length ?? 0) < 5) {
    throw new DomainError("Document an exception reason (at least 5 characters) for unpaid obligations or discrepancies");
  }

  const nextVersion = (latest?.version ?? 0) + 1;
  const id = newId();
  const t = nowIso();

  const record: EventSettlement = {
    id,
    org_id: ev.org_id,
    event_id: eventId,
    version: nextVersion,
    status: "closed",
    snapshot: evaluation.metrics,
    discrepancies: input.discrepancies?.trim() || null,
    notes: input.notes?.trim() || null,
    exception_reason: input.exception_reason?.trim() || null,
    reviewed_by: latest?.reviewed_by ?? actor,
    approved_by: actor,
    closed_at: t,
    created_by: actor,
    created_at: t,
  };

  const b = db().batch();
  b.set(ref(C.settlements, id), record);
  if (["distribution_completed", "financial_reconciliation", "completed"].includes(ev.status)) {
    b.update(ref(C.events, eventId), { status: "closed", closed_at: t });
  }
  writeAudit(b, {
    orgId: ev.org_id,
    eventId,
    actorId: actor,
    action: "settlement.closed",
    entityType: "settlement",
    entityId: id,
    previousState: latest ? { version: latest.version, status: latest.status } : null,
    newState: {
      version: nextVersion,
      status: "closed",
      netCollection: evaluation.metrics.netCollection,
      availableBalance: evaluation.metrics.availableBalance,
    },
    reason: input.exception_reason ?? input.notes ?? null,
  });
  await b.commit();
  return record;
}
