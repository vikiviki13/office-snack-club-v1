import { createHash } from "crypto";

export type RateLimitResult = { ok: boolean; retryAfterSec: number; unavailable?: boolean };

// A single Redis EVAL makes increment + expiry atomic across all Vercel instances.
const FIXED_WINDOW = `local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return { count, redis.call('PTTL', KEYS[1]) }`;
const UNAVAILABLE_RETRY_SEC = 30;

export async function rateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(windowMs) || windowMs < 1) {
    throw new Error("Rate limit and window must be positive integers");
  }
  const endpoint = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!endpoint || !token) return { ok: false, retryAfterSec: UNAVAILABLE_RETRY_SEC, unavailable: true };

  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:") return { ok: false, retryAfterSec: UNAVAILABLE_RETRY_SEC, unavailable: true };
    const redisKey = `osc:ratelimit:${createHash("sha256").update(key).digest("hex")}`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["EVAL", FIXED_WINDOW, "1", redisKey, String(windowMs)]),
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Rate limit store rejected the request");
    const body = await response.json() as { result?: unknown; error?: unknown };
    if (body.error || !Array.isArray(body.result) || body.result.length !== 2) throw new Error("Malformed rate limit response");
    const [count, ttl] = body.result.map(Number);
    if (!Number.isFinite(count) || !Number.isFinite(ttl)) throw new Error("Malformed rate limit counters");
    const retryAfterSec = Math.max(1, Math.ceil(Math.max(0, ttl) / 1000));
    return { ok: count <= limit, retryAfterSec: count <= limit ? 0 : retryAfterSec };
  } catch {
    // Fail closed: authentication and payment endpoints must not silently lose shared throttling.
    return { ok: false, retryAfterSec: UNAVAILABLE_RETRY_SEC, unavailable: true };
  }
}

/** Prefer the final proxy-added address to ignore client-supplied leftmost X-Forwarded-For values. */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",").map((x) => x.trim()).filter(Boolean);
  return forwarded?.at(-1) || headers.get("x-real-ip")?.trim() || "unknown";
}
