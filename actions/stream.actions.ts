"use server";

import { currentProfile } from "@/lib/current-profile";
import { getStreamServerClient } from "@/lib/stream-server";

export const tokenProvider = async () => {
  const user = await currentProfile();
  if (!user) throw new Error("User is not logged in");

  const client = getStreamServerClient();
  if (!client) throw new Error("Stream Video credentials are not configured");

  // Expire in 1 hour with 60s clock-skew buffer
  const exp = Math.floor(Date.now() / 1000) + 60 * 60;
  const tokenIssued = Math.floor(Date.now() / 1000) - 60;

  return client.createToken(user.id, exp, tokenIssued);
};
