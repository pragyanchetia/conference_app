"use client";

export type RoomSyncMessage = {
  type: "meeting-created" | "meeting-ended" | "meetings-updated";
  roomId: string;
  streamCallId?: string;
  timestamp: number;
};

export type DataSyncMessage = {
  type: "rooms-changed" | "room-updated" | "members-changed";
  roomId?: string;
  timestamp: number;
};

const CHANNEL_NAME = "confo-room-meetings-sync";
const AUTH_CHANNEL_NAME = "confo-auth-sync";
const AUTH_STORAGE_KEY = "confo-auth-sync-event";
const DATA_CHANNEL_NAME = "confo-data-sync";
const DATA_STORAGE_KEY = "confo-data-sync-event";
const DATA_LOCAL_EVENT = "confo-local-data-sync";

export function broadcastAuthSync(reason: "sign-in" | "sign-out" | "session-update" = "session-update") {
  if (typeof window === "undefined") return;
  const payload = { reason, timestamp: Date.now(), nonce: Math.random().toString(36).slice(2) };
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(AUTH_CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // Ignore restricted BroadcastChannel environments
  }
  try {
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore restricted localStorage environments
  }
}

export function subscribeAuthSync(onSync: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;

  let channel: BroadcastChannel | null = null;
  const bcHandler = () => onSync();
  try {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
      channel.addEventListener("message", bcHandler);
    }
  } catch {
    channel = null;
  }

  const storageHandler = (event: StorageEvent) => {
    if (event.key === AUTH_STORAGE_KEY && event.newValue) {
      onSync();
    }
  };
  window.addEventListener("storage", storageHandler);

  return () => {
    window.removeEventListener("storage", storageHandler);
    if (channel) {
      channel.removeEventListener("message", bcHandler);
      channel.close();
    }
  };
}

export function broadcastDataSync(message: Omit<DataSyncMessage, "timestamp">) {
  if (typeof window === "undefined") return;
  const payload: DataSyncMessage = { ...message, timestamp: Date.now() };
  try {
    window.dispatchEvent(new CustomEvent<DataSyncMessage>(DATA_LOCAL_EVENT, { detail: payload }));
  } catch {
    // Ignore
  }
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(DATA_CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // Ignore
  }
  try {
    window.localStorage.setItem(DATA_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore
  }
}

export function subscribeDataSync(onMessage: (msg: DataSyncMessage) => void): () => void {
  if (typeof window === "undefined") return () => undefined;

  const localHandler = (event: Event) => {
    const custom = event as CustomEvent<DataSyncMessage>;
    if (custom?.detail?.type) onMessage(custom.detail);
  };
  window.addEventListener(DATA_LOCAL_EVENT, localHandler);

  let channel: BroadcastChannel | null = null;
  const bcHandler = (event: MessageEvent<DataSyncMessage>) => {
    if (event?.data?.type) onMessage(event.data);
  };
  try {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(DATA_CHANNEL_NAME);
      channel.addEventListener("message", bcHandler);
    }
  } catch {
    channel = null;
  }

  const storageHandler = (event: StorageEvent) => {
    if (event.key === DATA_STORAGE_KEY && event.newValue) {
      try {
        const parsed = JSON.parse(event.newValue) as DataSyncMessage;
        if (parsed?.type) onMessage(parsed);
      } catch {
        // Ignore malformed payloads
      }
    }
  };
  window.addEventListener("storage", storageHandler);

  return () => {
    window.removeEventListener(DATA_LOCAL_EVENT, localHandler);
    window.removeEventListener("storage", storageHandler);
    if (channel) {
      channel.removeEventListener("message", bcHandler);
      channel.close();
    }
  };
}

export function broadcastRoomSync(message: Omit<RoomSyncMessage, "timestamp">) {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.postMessage({ ...message, timestamp: Date.now() } satisfies RoomSyncMessage);
    channel.close();
  } catch {
    // Ignore environments where BroadcastChannel is restricted
  }
}

export function subscribeRoomSync(onMessage: (msg: RoomSyncMessage) => void): () => void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return () => undefined;
  }
  try {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    const handler = (event: MessageEvent<RoomSyncMessage>) => {
      if (event?.data?.roomId) onMessage(event.data);
    };
    channel.addEventListener("message", handler);
    return () => {
      channel.removeEventListener("message", handler);
      channel.close();
    };
  } catch {
    return () => undefined;
  }
}

export function buildMeetingUrl(roomId: string, streamCallId: string): string {
  const path = `/room/${roomId}/meeting/${streamCallId}`;
  if (typeof window === "undefined") return path;
  return `${window.location.origin}${path}`;
}

/**
 * Sends a PATCH request with `keepalive: true` so the browser completes the request
 * even if triggered during tab close (`pagehide`) or route navigation unmount.
 */
export function endMeetingKeepalive(roomId: string, streamCallId: string): Promise<Response> {
  broadcastRoomSync({
    type: "meeting-ended",
    roomId,
    streamCallId,
  });
  return fetch("/api/meeting", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ roomId, streamCallId }),
    keepalive: true,
  });
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof window === "undefined" || !text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export async function shareOrCopyMeetingLink({
  title,
  url,
}: {
  title: string;
  url: string;
}): Promise<"shared" | "copied" | "cancelled" | "failed"> {
  if (typeof window === "undefined" || !url) return "failed";

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({
        title: title || "Confo Video Meeting",
        text: `Join our video meeting "${title || "Live Meeting"}" on Confo:`,
        url,
      });
      return "shared";
    } catch (err: any) {
      if (err?.name === "AbortError") return "cancelled";
      // Fall through to clipboard copy if OS share failed
    }
  }

  const copied = await copyTextToClipboard(url);
  return copied ? "copied" : "failed";
}
