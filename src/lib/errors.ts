import { DomainError } from "@/lib/db/errors";

/** DomainError messages are written for users. Anything else is logged and replaced by a generic message. */
export function friendlyError(error: unknown): string {
  if (error instanceof DomainError) return error.message;
  console.error("[server-error]", error);
  return "Something went wrong. Try again.";
}
