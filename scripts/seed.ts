// Seeds clearly-labelled DEMO data into the Firebase project in your .env.local. Development projects only.
// Usage: ALLOW_DEMO_SEED=true npm run seed
import { cert, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { DEMO_PASSWORD, seedDemo } from "../src/lib/db/seed-data";

if (process.env.ALLOW_DEMO_SEED !== "true") {
  console.error("Refusing to seed. This creates accounts with a known password and fake data.\nRun with ALLOW_DEMO_SEED=true against a DEVELOPMENT Firebase project only.");
  process.exit(1);
}

const json = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const sa = json ? JSON.parse(json) : { project_id: process.env.FIREBASE_PROJECT_ID, client_email: process.env.FIREBASE_CLIENT_EMAIL, private_key: (process.env.FIREBASE_PRIVATE_KEY ?? "").replace(/\\n/g, "\n") };
const app = initializeApp({ credential: cert(sa), projectId: sa.project_id });
const auth = getAuth(app);
console.log(`Seeding demo data into project "${sa.project_id}"…`);

seedDemo(getFirestore(app), async (u) => {
  try {
    await auth.createUser({ uid: u.uid, email: u.email, password: u.password, displayName: u.name, emailVerified: true });
  } catch (e) {
    if ((e as { code?: string }).code !== "auth/uid-already-exists" && (e as { code?: string }).code !== "auth/email-already-exists") throw e;
  }
}).then((r) => {
  console.log(r.events ? `Done: ${r.users} demo users, ${r.events} events.\nLogin: demo-admin@osc.demo / ${DEMO_PASSWORD}` : "Demo data already present. Nothing changed.");
  process.exit(0);
}).catch((e) => { console.error(e); process.exit(1); });
