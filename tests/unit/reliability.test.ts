import { describe, expect, it, vi } from "vitest";
import {
  STALE_UNENDED_MEETING_MS,
  canTransitionMeetingStatus,
  deriveEffectiveMeetingStatus,
  isMeetingJoinable,
  normalizeIdempotencyKey,
} from "@/lib/meeting-lifecycle";
import { checkMemoryRateLimit, checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { isTransientError, withRetry } from "@/lib/retry";

describe("Meeting Lifecycle State Machine (#17)", () => {
  it("enforces valid forward transitions and rejects backward/duplicate transitions", () => {
    expect(canTransitionMeetingStatus("SCHEDULED", "LIVE")).toBe(true);
    expect(canTransitionMeetingStatus("SCHEDULED", "CANCELLED")).toBe(true);
    expect(canTransitionMeetingStatus("SCHEDULED", "ENDED")).toBe(true);
    expect(canTransitionMeetingStatus("LIVE", "ENDED")).toBe(true);

    // Invalid transitions
    expect(canTransitionMeetingStatus("ENDED", "LIVE")).toBe(false);
    expect(canTransitionMeetingStatus("ENDED", "SCHEDULED")).toBe(false);
    expect(canTransitionMeetingStatus("CANCELLED", "LIVE")).toBe(false);
    expect(canTransitionMeetingStatus("LIVE", "LIVE")).toBe(false);
  });

  it("auto-expires stale unended calls older than 12 hours and blocks joining ended calls (#9)", () => {
    const now = Date.now();
    const upcoming = {
      status: "SCHEDULED" as const,
      startsAt: new Date(now + 30 * 60_000),
      endedAt: null,
    };
    expect(deriveEffectiveMeetingStatus(upcoming, now)).toBe("SCHEDULED");
    expect(isMeetingJoinable(upcoming, now)).toBe(true);

    const ended = {
      status: "ENDED" as const,
      startsAt: new Date(now - 10 * 60_000),
      endedAt: new Date(now - 60_000),
    };
    expect(deriveEffectiveMeetingStatus(ended, now)).toBe("ENDED");
    expect(isMeetingJoinable(ended, now)).toBe(false);

    const staleAbandoned = {
      status: "LIVE" as const,
      startsAt: new Date(now - STALE_UNENDED_MEETING_MS - 60_000),
      endedAt: null,
    };
    expect(deriveEffectiveMeetingStatus(staleAbandoned, now)).toBe("ENDED");
    expect(isMeetingJoinable(staleAbandoned, now)).toBe(false);
  });

  it("normalizes and scopes idempotency keys per user and room (#4, #37)", () => {
    expect(normalizeIdempotencyKey("u1", "r1", "req-123")).toBe("u1:r1:req-123");
    expect(normalizeIdempotencyKey("u1", "r1", "   ")).toBeNull();
    expect(normalizeIdempotencyKey("u1", "r1", "bad key with spaces")).toBeNull();
    expect(normalizeIdempotencyKey("u1", "r1", "x".repeat(90))).toBeNull();
  });
});

describe("Retry with Exponential Backoff (#36)", () => {
  it("retries transient 503/timeout failures and succeeds", async () => {
    let calls = 0;
    const result = await withRetry(
      async () => {
        calls += 1;
        if (calls < 3) {
          const err = new Error("Service temporarily unavailable") as Error & { status?: number };
          err.status = 503;
          throw err;
        }
        return "ok";
      },
      { maxAttempts: 3, baseDelayMs: 10, maxDelayMs: 30 }
    );

    expect(result).toBe("ok");
    expect(calls).toBe(3);
  });

  it("fails fast without retrying permanent 4xx errors", async () => {
    let calls = 0;
    const permanentError = Object.assign(new Error("Forbidden"), { status: 403 });
    expect(isTransientError(permanentError)).toBe(false);

    await expect(
      withRetry(
        async () => {
          calls += 1;
          throw permanentError;
        },
        { maxAttempts: 3, baseDelayMs: 10 }
      )
    ).rejects.toThrow("Forbidden");

    expect(calls).toBe(1);
  });
});

describe("Rate Limiting & Safe IP Extraction (#24, #34, #50)", () => {
  it("ignores spoofed leftmost X-Forwarded-For values in favor of proxy-verified IPs", () => {
    const spoofedHeaders = new Headers({
      "x-forwarded-for": "1.2.3.4, 198.51.100.42",
    });
    expect(getClientIp(spoofedHeaders)).toBe("198.51.100.42");

    const cfHeaders = new Headers({
      "cf-connecting-ip": "203.0.113.9",
      "x-forwarded-for": "1.2.3.4, 198.51.100.42",
    });
    expect(getClientIp(cfHeaders)).toBe("203.0.113.9");
  });

  it("enforces fixed-window limits and returns Retry-After seconds", () => {
    expect(checkMemoryRateLimit("invite:u1", 2, 60_000).allowed).toBe(true);
    expect(checkMemoryRateLimit("invite:u1", 2, 60_000).allowed).toBe(true);
    const blocked = checkMemoryRateLimit("invite:u1", 2, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("uses Upstash Redis pipeline when configured and falls back cleanly on Redis outage (#50)", async () => {
    const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
    const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
    process.env.UPSTASH_REDIS_REST_URL = "https://mock-upstash.example.com";
    process.env.UPSTASH_REDIS_REST_TOKEN = "mock-token";

    try {
      // 1. Redis returns count over limit -> blocks
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(JSON.stringify([{ result: 11 }, { result: 45_000 }]), { status: 200 })
      );
      const limited = await checkRateLimit("login:ip:user", 10, 60_000);
      expect(limited.allowed).toBe(false);
      expect(limited.retryAfterSeconds).toBe(45);

      // 2. Redis network outage -> falls back gracefully to in-memory limiter without crashing
      vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("ECONNRESET"));
      const fallback = await checkRateLimit("login:ip:user-fallback", 5, 60_000);
      expect(fallback.allowed).toBe(true);
    } finally {
      process.env.UPSTASH_REDIS_REST_URL = prevUrl;
      process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
    }
  });
});
