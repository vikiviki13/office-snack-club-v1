import { DomainError } from "@/lib/db/errors";

/** DomainError messages are written for users. Anything else is logged and replaced by a generic message. */
export function friendlyError(error: unknown): string {
  if (error instanceof DomainError) return error.message;
  // Avoid logging raw SDK errors: they can contain identifiers, storage paths or request metadata.
  console.error("[server-error]", error instanceof Error ? error.name : "unknown");
  return "Something went wrong. Try again.";
}
