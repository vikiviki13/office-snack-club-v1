import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const COLLECTIONS = { orgs: "organizations", memberships: "memberships", guards: "org_admin_guards" };

type Org = { created_by?: string };
type Member = { org_id: string; user_id: string; role: string; created_at?: string };

async function main() {
  const json = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const serviceAccount = json ? JSON.parse(json) : {
    project_id: process.env.FIREBASE_PROJECT_ID,
    client_email: process.env.FIREBASE_CLIENT_EMAIL,
    private_key: (process.env.FIREBASE_PRIVATE_KEY ?? "").replace(/\\n/g, "\n"),
  };
  if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) throw new Error("Firebase Admin credentials are not configured");
  const app = getApps()[0] ?? initializeApp({ credential: cert(serviceAccount), projectId: serviceAccount.project_id });
  const firestore = getFirestore(app);
  const organizations = await firestore.collection(COLLECTIONS.orgs).get();
  let guardsCreated = 0;
  let adminsRepaired = 0;
  let emptyOrganizations = 0;

  for (const orgDoc of organizations.docs) {
    const guardRef = firestore.collection(COLLECTIONS.guards).doc(orgDoc.id);
    const membershipQuery = firestore.collection(COLLECTIONS.memberships).where("org_id", "==", orgDoc.id);
    const result = await firestore.runTransaction(async (tx) => {
      const [guardSnap, memberSnap] = await Promise.all([tx.get(guardRef), tx.get(membershipQuery)]);
      const members = memberSnap.docs.map((d) => ({ ...d.data() as Member, id: d.id }));
      let promoted: string | null = null;
      if (!members.some((m) => m.role === "admin")) {
        if (members.length === 0) {
          if (!guardSnap.exists) tx.set(guardRef, { org_id: orgDoc.id, revision: 0, updated_at: new Date().toISOString() });
          return { guardCreated: !guardSnap.exists, promoted: null, empty: true };
        }
        const owner = (orgDoc.data() as Org).created_by;
        const candidate = members.find((m) => m.user_id === owner)
          ?? members.sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")))[0];
        tx.update(firestore.collection(COLLECTIONS.memberships).doc(candidate.id), { role: "admin" });
        promoted = candidate.user_id;
      }
      tx.set(guardRef, { org_id: orgDoc.id, revision: ((guardSnap.data() as { revision?: number } | undefined)?.revision ?? 0) + 1, updated_at: new Date().toISOString() });
      return { guardCreated: !guardSnap.exists, promoted, empty: false };
    });
    if (result.guardCreated) guardsCreated++;
    if (result.promoted) adminsRepaired++;
    if (result.empty) emptyOrganizations++;
  }
  console.log(JSON.stringify({ organizations: organizations.size, guardsCreated, adminsRepaired, emptyOrganizations }));
}

main().catch((error: unknown) => {
  console.error("Organization admin migration failed", error instanceof Error ? error.name : "unknown");
  process.exitCode = 1;
});
