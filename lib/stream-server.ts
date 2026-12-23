import "server-only";
import { StreamClient } from "@stream-io/node-sdk";

declare global {
  var streamServerClient: StreamClient | undefined;
}

const STREAM_TIMEOUT_MS = 10_000;

export function getStreamServerClient(): StreamClient | null {
  const apiKey = process.env.NEXT_PUBLIC_STREAM_API_KEY;
  const apiSecret = process.env.STREAM_SECRET_KEY;
  if (!apiKey || !apiSecret) return null;

  if (
    !globalThis.streamServerClient ||
    globalThis.streamServerClient.options?.timeout !== STREAM_TIMEOUT_MS
  ) {
    globalThis.streamServerClient = new StreamClient(apiKey, apiSecret, {
      timeout: STREAM_TIMEOUT_MS,
    });
  }
  return globalThis.streamServerClient;
}
