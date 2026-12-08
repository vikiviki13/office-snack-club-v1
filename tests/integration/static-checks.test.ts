import { readFileSync, existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const walk = (dir: string): string[] => readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(`${dir}/${d.name}`) : [`${dir}/${d.name}`]));
const srcFiles = walk("src").filter((x) => /\.(ts|tsx)$/.test(x));

describe("Firestore and Storage rules (static)", () => {
  const rules = read("firestore.rules");
  it("grants no client writes anywhere", () => {
    expect(rules).not.toMatch(/allow\s+(write|create|update|delete)/);
    expect(rules).not.toMatch(/allow\s+[a-z, ]*(write|create|update|delete)[a-z, ]*:/);
  });
  it("limits client reads to notifications, payments, participants and events, each scoped to the user or their organization", () => {
    const matches = [...rules.matchAll(/match \/(\w+)\/\{id\}/g)].map((m) => m[1]).sort();
    expect(matches).toEqual(["events", "notifications", "participants", "payments"]);
    expect(rules).toContain("resource.data.user_id == request.auth.uid");
    expect(rules).toContain("isManager(resource.data.org_id)");
    expect(rules).not.toMatch(/allow read: if true/);
    expect(rules).not.toMatch(/match \/\{document=\*\*\}\s*\{\s*allow[^}]*if true/);
  });
  it("keeps users, memberships, invitations, settings, webhooks and txn locks server-only", () => {
    for (const c of ["users", "memberships", "invitations", "payment_settings", "webhook_events", "txn_locks", "expenses", "activity_logs"]) expect(rules).not.toContain(`match /${c}/`);
  });
  it("denies all client access to Storage", () => {
    const s = read("storage.rules");
    expect(s).toContain("allow read, write: if false");
    expect(s).not.toMatch(/if true|request\.auth/);
  });
  it("ships firebase.json wiring both rule files", () => {
    const f = JSON.parse(read("firebase.json"));
    expect(f.firestore.rules).toBe("firestore.rules");
    expect(f.storage.rules).toBe("storage.rules");
  });
});

describe("secrets and server-only code", () => {
  it("only lib/firebase/admin.ts reads service-account credentials", () => {
    for (const f of srcFiles) {
      const t = read(f);
      if (/FIREBASE_PRIVATE_KEY|FIREBASE_SERVICE_ACCOUNT_JSON|FIREBASE_CLIENT_EMAIL/.test(t)) expect(f).toMatch(/lib\/firebase\/admin\.ts$/);
    }
  });
  it("client components never import server-only modules", () => {
    for (const f of srcFiles) {
      const t = read(f);
      if (t.startsWith('"use client"')) expect(t, f).not.toMatch(/firebase\/admin|lib\/db\/|firebase-admin|lib\/storage|lib\/auth"/);
    }
  });
  it("all database access modules are server-only", () => {
    for (const f of ["src/lib/db/core.ts", "src/lib/db/ops.ts", "src/lib/db/queries.ts", "src/lib/firebase/admin.ts", "src/lib/storage.ts"]) expect(read(f)).toContain('import "server-only"');
  });
  it("ships .env.example with Firebase and integration placeholders and no values", () => {
    const env = read(".env.example");
    for (const k of ["NEXT_PUBLIC_FIREBASE_API_KEY", "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", "NEXT_PUBLIC_FIREBASE_PROJECT_ID", "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET", "NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID", "NEXT_PUBLIC_FIREBASE_APP_ID", "FIREBASE_SERVICE_ACCOUNT_JSON", "FIREBASE_PROJECT_ID", "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "PAYMENT_PROVIDER", "PAYMENT_PROVIDER_SECRET", "PAYMENT_WEBHOOK_SECRET", "WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_BUSINESS_ACCOUNT_ID", "NEXT_PUBLIC_APP_URL"]) expect(env).toMatch(new RegExp(k === "NEXT_PUBLIC_APP_URL" ? `^${k}=http://localhost:3000$` : `^${k}=$`, "m"));
    expect(env).not.toMatch(/BEGIN PRIVATE KEY|AIza[0-9A-Za-z_-]{20,}/);
    expect(JSON.stringify(read(".gitignore"))).toContain(".env");
  });
  it("no leftover Supabase code or dependency", () => {
    expect(read("package.json")).not.toMatch(/supabase/i);
    for (const f of srcFiles) expect(read(f), f).not.toMatch(/supabase/i);
  });
});

describe("PWA installation readiness", () => {
  const manifest = JSON.parse(read("public/manifest.json"));
  it("has a valid manifest", () => {
    expect(manifest.name).toBe("Office Snack Club");
    expect(manifest.short_name).toBeTruthy();
    expect(manifest.display).toBe("standalone");
    expect(manifest.theme_color).toBe("#059669");
    const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toContain("192x192");
    expect(sizes).toContain("512x512");
    expect(manifest.icons.some((i: { purpose: string }) => i.purpose === "maskable")).toBe(true);
  });
  it("ships every icon as a real PNG, plus the apple touch icon", () => {
    for (const i of manifest.icons) {
      const p = path.join(root, "public", i.src);
      expect(existsSync(p)).toBe(true);
      expect(readFileSync(p).subarray(1, 4).toString()).toBe("PNG");
    }
    expect(existsSync(path.join(root, "public/icons/apple-touch-icon.png"))).toBe(true);
  });
  it("has an offline page and a service worker that never caches mutations or API calls", () => {
    expect(existsSync(path.join(root, "public/offline.html"))).toBe(true);
    const sw = read("public/sw.js");
    expect(sw).toContain('req.method !== "GET"');
    expect(sw).toContain('"/api/"');
    expect(sw).toContain("/offline.html");
    expect(sw).toContain("SKIP_WAITING");
  });
  it("links the manifest and registers the worker", () => {
    expect(read("src/app/layout.tsx")).toContain('manifest: "/manifest.json"');
    expect(read("src/components/shared/pwa.tsx")).toContain('register("/sw.js")');
  });
});
