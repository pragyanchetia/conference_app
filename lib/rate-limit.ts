import "server-only";
import { logger } from "@/lib/logger";

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
}

type RateBucket = {
  count: number;
  resetAt: number;
};

const buckets = new Map<string, RateBucket>();

/**
 * Synchronous in-memory fixed-window limiter used in local development
 * and as an automatic fail-safe fallback if Redis is temporarily unreachable.
 */
export function checkMemoryRateLimit(
  key: string,
  limit: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();
  if (buckets.size > 5000) {
    buckets.forEach((value, bucketKey) => {
      if (value.resetAt <= now) buckets.delete(bucketKey);
    });
  }

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return {
      allowed: true,
      retryAfterSeconds: 0,
      remaining: Math.max(0, limit - 1),
    };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      remaining: 0,
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    retryAfterSeconds: 0,
    remaining: Math.max(0, limit - existing.count),
  };
}

/**
 * Distributed rate limiter backed by Upstash Redis REST API when configured
 * (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`), with seamless fallback
 * to in-memory buckets so Redis outages or local dev setups never crash requests.
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): Promise<RateLimitResult> {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (!redisUrl || !redisToken) {
    return checkMemoryRateLimit(key, limit, windowMs);
  }

  const redisKey = `confo:rl:${key}`;
  const baseUrl = redisUrl.replace(/\/+$/, "");

  try {
    const res = await fetch(`${baseUrl}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redisToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", redisKey],
        ["PTTL", redisKey],
      ]),
      cache: "no-store",
      signal: AbortSignal.timeout(1_500),
    });

    if (!res.ok) {
      throw new Error(`Upstash HTTP ${res.status}`);
    }

    const payload = (await res.json()) as Array<{ result?: number; error?: string }>;
    const count = Number(payload?.[0]?.result ?? 0);
    let pttl = Number(payload?.[1]?.result ?? -1);

    if (!Number.isFinite(count) || count <= 0) {
      throw new Error("Unexpected Upstash pipeline payload");
    }

    // First increment or missing TTL: set window expiration
    if (count === 1 || pttl < 0) {
      pttl = windowMs;
      await fetch(`${baseUrl}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${redisToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([["PEXPIRE", redisKey, windowMs]]),
        cache: "no-store",
        signal: AbortSignal.timeout(1_500),
      }).catch(() => undefined);
    }

    if (count > limit) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(pttl / 1000)),
        remaining: 0,
      };
    }

    return {
      allowed: true,
      retryAfterSeconds: 0,
      remaining: Math.max(0, limit - count),
    };
  } catch (error) {
    logger.warn("rate_limit.redis_fallback", { operation: "checkRateLimit" }, error);
    return checkMemoryRateLimit(key, limit, windowMs);
  }
}

export function resetMemoryRateLimitsForTests() {
  buckets.clear();
}

/**
 * Extracts client IP safely by preferring platform-verified proxy headers
 * and reading the rightmost proxy-appended hop on generic `X-Forwarded-For`
 * so client-spoofed leftmost entries cannot bypass rate limits.
 */
export function getClientIp(headers?: Headers | null): string {
  if (!headers) return "local";

  const trustedHeaders = [
    "cf-connecting-ip",
    "x-vercel-forwarded-for",
    "fly-client-ip",
    "x-real-ip",
  ];

  for (const name of trustedHeaders) {
    const raw = headers.get(name);
    if (raw) {
      const first = raw.split(",")[0]?.trim();
      if (first) return first;
    }
  }

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const hops = forwarded
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (hops.length > 0) {
      return hops[hops.length - 1];
    }
  }

  return "local";
}
