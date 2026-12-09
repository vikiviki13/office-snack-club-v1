import "server-only";
import { randomUUID } from "crypto";
import { adminBucket } from "@/lib/firebase/admin";

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const ALLOWED: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

export function validateUpload(file: File | null | undefined, opts: { imagesOnly?: boolean } = {}): string | null {
  if (!file || file.size === 0) return null;
  if (file.size > MAX_UPLOAD_BYTES) return "File is larger than 4 MB";
  const ext = ALLOWED[file.type];
  if (!ext || (opts.imagesOnly && ext === "pdf")) return opts.imagesOnly ? "Upload a JPG, PNG or WebP image" : "Upload a JPG, PNG, WebP or PDF file";
  return null;
}

/** Checks the real file signature so a renamed script can't pass as an image. */
export function sniffMatches(bytes: Uint8Array, mime: string): boolean {
  const starts = (sig: number[], off = 0) => sig.every((b, i) => bytes[off + i] === b);
  if (mime === "image/jpeg") return starts([0xff, 0xd8, 0xff]);
  if (mime === "image/png") return starts([0x89, 0x50, 0x4e, 0x47]);
  if (mime === "image/webp") return starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8);
  if (mime === "application/pdf") return starts([0x25, 0x50, 0x44, 0x46]);
  return false;
}

/** Saves to a private path. Files are never public: pages hand out short-lived signed URLs after checking access. */
export async function uploadValidated(prefix: string, file: File): Promise<{ path?: string; error?: string }> {
  const err = validateUpload(file);
  if (err) return { error: err };
  const buf = new Uint8Array(await file.arrayBuffer());
  if (!sniffMatches(buf, file.type)) return { error: "The file content doesn't match its type" };
  const path = `${prefix}/${randomUUID()}.${ALLOWED[file.type]}`;
  try {
    await adminBucket().file(path).save(Buffer.from(buf), { contentType: file.type, resumable: false });
    return { path };
  } catch {
    return { error: "Upload failed. Check that Firebase Storage is enabled for this project." };
  }
}

export async function signedUrl(path: string | null | undefined, seconds = 300): Promise<string | null> {
  if (!path) return null;
  try {
    const [url] = await adminBucket().file(path).getSignedUrl({ action: "read", expires: Date.now() + seconds * 1000 });
    return url;
  } catch {
    return null;
  }
}

/** Deletes a private object from Firebase Storage (best-effort; ignores missing files). */
export async function deleteStorageObject(path: string | null | undefined): Promise<void> {
  if (!path) return;
  try {
    await adminBucket().file(path).delete({ ignoreNotFound: true });
  } catch {
    // Best-effort cleanup; never fail user request on orphaned file cleanup
  }
}
