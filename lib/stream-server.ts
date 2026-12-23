import "server-only";
import { StreamClient } from "@stream-io/node-sdk";

declare global {
  var streamServerClient: StreamClient | undefined;
}

export function getStreamServerClient(): StreamClient | null {
  const apiKey = process.env.NEXT_PUBLIC_STREAM_API_KEY;
  const apiSecret = process.env.STREAM_SECRET_KEY;
  if (!apiKey || !apiSecret) return null;

  if (!globalThis.streamServerClient) {
    globalThis.streamServerClient = new StreamClient(apiKey, apiSecret);
  }
  return globalThis.streamServerClient;
}
