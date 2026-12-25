export type MeetingLifecycleStatus = "SCHEDULED" | "LIVE" | "ENDED" | "CANCELLED";

const VALID_TRANSITIONS: Record<MeetingLifecycleStatus, readonly MeetingLifecycleStatus[]> = {
  SCHEDULED: ["LIVE", "ENDED", "CANCELLED"],
  LIVE: ["ENDED"],
  ENDED: [],
  CANCELLED: [],
};

/**
 * Scheduled calls that never ended after 12 hours past their start time
 * are considered stale/abandoned so they do not clog the "Live" banner forever.
 */
export const STALE_UNENDED_MEETING_MS = 12 * 60 * 60 * 1000;

export function canTransitionMeetingStatus(
  from: MeetingLifecycleStatus,
  to: MeetingLifecycleStatus
): boolean {
  if (from === to) return false;
  return VALID_TRANSITIONS[from]?.includes(to) ?? false;
}

export function deriveEffectiveMeetingStatus(
  meeting: {
    status?: MeetingLifecycleStatus | string | null;
    startsAt: Date | string;
    endedAt: Date | string | null;
  },
  nowMs = Date.now()
): MeetingLifecycleStatus {
  if (meeting.status === "CANCELLED") return "CANCELLED";
  if (meeting.endedAt || meeting.status === "ENDED") return "ENDED";

  const startMs = new Date(meeting.startsAt).getTime();
  if (Number.isFinite(startMs) && nowMs - startMs > STALE_UNENDED_MEETING_MS) {
    return "ENDED";
  }

  if (meeting.status === "LIVE" || (Number.isFinite(startMs) && startMs <= nowMs)) {
    return "LIVE";
  }

  return "SCHEDULED";
}

export function isMeetingJoinable(
  meeting: {
    status?: MeetingLifecycleStatus | string | null;
    startsAt: Date | string;
    endedAt: Date | string | null;
  },
  nowMs = Date.now()
): boolean {
  const effective = deriveEffectiveMeetingStatus(meeting, nowMs);
  return effective === "SCHEDULED" || effective === "LIVE";
}

export function normalizeIdempotencyKey(
  userId: string,
  roomId: string,
  rawKey: unknown
): string | null {
  if (typeof rawKey !== "string") return null;
  const trimmed = rawKey.trim();
  if (!trimmed || trimmed.length > 80 || !/^[A-Za-z0-9._:-]+$/.test(trimmed)) {
    return null;
  }
  return `${userId}:${roomId}:${trimmed}`;
}
