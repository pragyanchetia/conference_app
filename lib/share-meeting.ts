"use client";

export type RoomSyncMessage = {
  type: "meeting-created" | "meeting-ended" | "meetings-updated";
  roomId: string;
  streamCallId?: string;
  timestamp: number;
};

const CHANNEL_NAME = "confo-room-meetings-sync";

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
