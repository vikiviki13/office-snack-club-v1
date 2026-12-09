import "server-only";
import { randomUUID } from "crypto";
import { adminBucket } from "@/lib/firebase/admin";
import { getContext } from "@/lib/auth";

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const ALLOWED: Record<string, { extension: string; acceptedExtensions: string[] }> = {
  "image/jpeg": { extension: "jpg", acceptedExtensions: ["jpg", "jpeg"] },
  "image/png": { extension: "png", acceptedExtensions: ["png"] },
  "image/webp": { extension: "webp", acceptedExtensions: ["webp"] },
  "application/pdf": { extension: "pdf", acceptedExtensions: ["pdf"] },
};
const SAFE_SEGMENT = /^[A-Za-z0-9_-]{1,128}$/;
const SAFE_OBJECT_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp|pdf)$/i;

export function sanitizeFileName(value: string): string {
  const leaf = value.replace(/\\/g, "/").split("/").at(-1) ?? "attachment";
  const clean = leaf.normalize("NFKC").replace(/[\u0000-\u001f\u007f]/g, "").replace(/[^\p{L}\p{N}._ -]/gu, "_").trim().replace(/^[. ]+|[. ]+$/g, "");
  return (clean || "attachment").slice(0, 120);
}

export function validateUpload(file: File | null | undefined, opts: { imagesOnly?: boolean } = {}): string | null {
  if (!file || file.size === 0) return null;
  if (file.size > MAX_UPLOAD_BYTES) return "File is larger than 4 MB";
  const spec = ALLOWED[file.type];
  if (!spec || (opts.imagesOnly && file.type === "application/pdf")) return opts.imagesOnly ? "Upload a JPG, PNG or WebP image" : "Upload a JPG, PNG, WebP or PDF file";
  const extension = file.name.split(".").at(-1)?.toLowerCase();
  if (!extension || !spec.acceptedExtensions.includes(extension)) return "The file extension does not match its declared type";
  return null;
}

/** Validates signatures, including the full identifying header, against the declared MIME type. */
export function sniffMatches(bytes: Uint8Array, mime: string): boolean {
  const starts = (sig: number[], off = 0) => bytes.length >= off + sig.length && sig.every((b, i) => bytes[off + i] === b);
  if (mime === "image/jpeg") return starts([0xff, 0xd8, 0xff]);
  if (mime === "image/png") return starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (mime === "image/webp") return starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8);
  if (mime === "application/pdf") return starts([0x25, 0x50, 0x44, 0x46, 0x2d]);
  return false;
}

function safeUploadPrefix(prefix: string): boolean {
  const parts = prefix.split("/");
  if (parts.length === 2 && ["dish-photos", "payment-qr"].includes(parts[0])) return SAFE_SEGMENT.test(parts[1]);
  if (parts.length === 3 && ["proofs", "receipts"].includes(parts[0])) return parts.slice(1).every((p) => SAFE_SEGMENT.test(p));
  return false;
}

/** Saves to a private path. The original filename is never used as an object path. */
export async function uploadValidated(prefix: string, file: File): Promise<{ path?: string; error?: string }> {
  const err = validateUpload(file);
  if (err) return { error: err };
  if (!safeUploadPrefix(prefix)) return { error: "Invalid private storage destination" };
  try {
    const orgId = prefix.split("/")[1];
    const context = await getContext();
    if (!context || !context.memberships.some((m) => m.org_id === orgId)) return { error: "You do not have access to this organization" };
    const buf = new Uint8Array(await file.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_UPLOAD_BYTES) return { error: "File size is invalid" };
    if (!sniffMatches(buf, file.type)) return { error: "The file content doesn't match its type" };
    const path = `${prefix}/${randomUUID()}.${ALLOWED[file.type].extension}`;
    await adminBucket().file(path).save(Buffer.from(buf), {
      resumable: false,
      metadata: { contentType: file.type, cacheControl: "private, no-store" },
    });
    return { path };
  } catch {
    return { error: "Upload failed. Check that Firebase Storage is enabled for this project." };
  }
}

export interface StorageAccess { orgId: string; resourceId?: string; publicShare?: boolean }

function pathBelongsTo(path: string, access: StorageAccess): boolean {
  const parts = path.split("/");
  if (parts.some((p) => p === "." || p === "..") || parts[1] !== access.orgId || !SAFE_SEGMENT.test(access.orgId)) return false;
  if (!SAFE_OBJECT_NAME.test(parts.at(-1) ?? "")) return false;
  if (["dish-photos", "payment-qr"].includes(parts[0])) return parts.length === 3;
  if (["proofs", "receipts"].includes(parts[0])) return parts.length === 4 && SAFE_SEGMENT.test(parts[2]) && parts[2] === access.resourceId;
  return false;
}

/** Caller must first load the referenced event/payment/expense through its authorized server query. */
export async function signedUrl(path: string | null | undefined, access: StorageAccess, seconds = 300): Promise<string | null> {
  if (!path || !pathBelongsTo(path, access)) return null;
  if (access.publicShare) {
    if (!path.startsWith("dish-photos/")) return null;
  } else {
    const context = await getContext().catch(() => null);
    if (!context || !context.memberships.some((m) => m.org_id === access.orgId)) return null;
  }
  try {
    const expiresIn = Math.max(30, Math.min(300, Math.floor(seconds)));
    const [url] = await adminBucket().file(path).getSignedUrl({ action: "read", expires: Date.now() + expiresIn * 1000 });
    return url;
  } catch {
    return null;
  }
}

