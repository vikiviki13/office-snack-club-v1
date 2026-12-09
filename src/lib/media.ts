import "server-only";
import { signedUrl } from "@/lib/storage";

/** Dish photos live in private storage; pages show them through a signed URL valid for a few hours. */
export async function dishPhotoUrl(path: string | null | undefined, orgId: string, publicShare = false): Promise<string | null> {
  return signedUrl(path, { orgId, publicShare }, 300);
}
