"use server";

import { currentProfile } from "@/lib/current-profile";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";
import { withRetry } from "@/lib/retry";
import { getStreamServerClient } from "@/lib/stream-server";

export const tokenProvider = async () => {
  const user = await currentProfile();
  if (!user) throw new Error("User is not logged in");

  const rate = await checkRateLimit(`stream-token:${user.id}`, 30, 60 * 1000);
  if (!rate.allowed) {
    throw new Error("Too many video token requests. Please wait a moment and retry.");
  }

  const client = getStreamServerClient();
  if (!client) throw new Error("Stream Video credentials are not configured");

  // Lazily sync only the current user into Stream (avoids O(N) bulk member upserts on every call creation)
  await withRetry(
    () =>
      client.upsertUsers({
        users: {
          [user.id]: {
            id: user.id,
            name: user.name || user.email || user.id,
            image: user.image || undefined,
          },
        },
      }),
    { maxAttempts: 2, baseDelayMs: 150 }
  ).catch((error) => {
    logger.warn("stream.token_user_upsert_failed", { userId: user.id }, error);
  });

  // Expire in 1 hour with 60s clock-skew buffer
  const exp = Math.floor(Date.now() / 1000) + 60 * 60;
  const tokenIssued = Math.floor(Date.now() / 1000) - 60;

  return client.createToken(user.id, exp, tokenIssued);
};
