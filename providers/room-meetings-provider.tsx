"use client";

import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import axios from "axios";
import { useStreamVideoClient } from "@stream-io/video-react-sdk";
import useUser from "@/hooks/useUser";
import { meetingRecordType, roomType } from "@/components/data-for-lists/data-list";
import { ToastAction } from "@/components/ui/toast";
import { toast } from "@/components/ui/use-toast";
import { deriveEffectiveMeetingStatus } from "@/lib/meeting-lifecycle";
import {
  broadcastRoomSync,
  endMeetingKeepalive,
  subscribeDataSync,
  subscribeRoomSync,
} from "@/lib/share-meeting";

interface EndMeetingOptions {
  keepalive?: boolean;
  silentError?: boolean;
}

interface RoomMeetingsContextValue {
  roomId: string;
  roomAdminId: string | null;
  meetings: meetingRecordType[];
  ongoingCalls: meetingRecordType[];
  upcomingCalls: meetingRecordType[];
  endedCalls: meetingRecordType[];
  isLoading: boolean;
  endingCallId: string | null;
  refreshMeetings: (options?: { silent?: boolean }) => Promise<void>;
  upsertLocalMeeting: (meeting: meetingRecordType) => void;
  endMeeting: (streamCallId: string, options?: EndMeetingOptions) => Promise<boolean>;
  canManageMeeting: (meeting: meetingRecordType) => boolean;
}

const RoomMeetingsContext = createContext<RoomMeetingsContextValue | null>(null);

// Coordinated sync intervals (#32):
// - Stream WebSocket: primary real-time cross-device notifications
// - BroadcastChannel: instant same-browser multi-tab sync
// - HTTP Polling: 60s periodic reconciliation when WebSocket is connected (15s fallback if degraded),
//   and paused entirely while inside an active `/meeting/` video call route.
const FALLBACK_POLL_HEALTHY_MS = 60_000;
const FALLBACK_POLL_DEGRADED_MS = 15_000;
const CLOCK_TICK_MS = 10_000;
const LOCAL_END_TOMBSTONE_TTL_MS = 30_000;

export const RoomMeetingsProvider = ({
  roomId,
  roomAdminId: initialRoomAdminId,
  children,
}: {
  roomId: string;
  roomAdminId: string | null;
  children: ReactNode;
}) => {
  const router = useRouter();
  const pathname = usePathname();
  const client = useStreamVideoClient();
  const { user } = useUser();

  const [roomAdminId, setRoomAdminId] = useState<string | null>(initialRoomAdminId);
  const [meetings, setMeetings] = useState<meetingRecordType[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [endingCallId, setEndingCallId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isWsHealthy, setIsWsHealthy] = useState(Boolean(client));

  const hasInitializedRef = useRef(false);
  const notifiedCallIdsRef = useRef<Set<string>>(new Set());
  const inFlightRef = useRef(false);
  const pathnameRef = useRef(pathname);
  // Monotonic mutation guard & tombstones prevent out-of-order poll responses from reverting newer WebSocket/optimistic states (#31)
  const latestAppliedTimestampRef = useRef(0);
  const localEndedTombstonesRef = useRef<
    Map<string, { endedAt: string; expiresAt: number }>
  >(new Map());

  useEffect(() => {
    setRoomAdminId(initialRoomAdminId);
  }, [initialRoomAdminId]);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    setIsWsHealthy(Boolean(client));
  }, [client]);

  // Reset tracking when switching rooms
  useEffect(() => {
    hasInitializedRef.current = false;
    notifiedCallIdsRef.current.clear();
    localEndedTombstonesRef.current.clear();
    latestAppliedTimestampRef.current = 0;
    setMeetings([]);
    setIsLoading(true);
  }, [roomId]);

  // Periodic clock tick so scheduled meetings automatically promote from Upcoming -> Ongoing on time
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const notifyTeammateOfLiveMeeting = useCallback(
    (meeting: meetingRecordType) => {
      if (!user?.id) return;
      if (meeting.createdById === user.id) return;
      if (notifiedCallIdsRef.current.has(meeting.streamCallId)) return;

      notifiedCallIdsRef.current.add(meeting.streamCallId);

      const targetPath = `/room/${roomId}/meeting/${meeting.streamCallId}`;
      if (pathnameRef.current?.startsWith(targetPath)) return;

      const hostName =
        meeting.createdBy?.name || meeting.createdBy?.email || "A team member";

      toast({
        title: `Live meeting started by ${hostName}`,
        description: meeting.title || "Instant Meeting",
        action: (
          <ToastAction
            altText="Join live meeting"
            onClick={() => router.push(targetPath)}
            className="border-sky-400/40 bg-sky-400 font-semibold text-dark-2 hover:bg-sky-300"
          >
            Join Now
          </ToastAction>
        ),
      });
    },
    [roomId, router, user?.id]
  );

  const refreshMeetings = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!user?.id || !roomId) return;
      if (inFlightRef.current) return;

      inFlightRef.current = true;
      const requestStartedAt = Date.now();
      if (!options?.silent && !hasInitializedRef.current) {
        setIsLoading(true);
      }

      try {
        const res = await axios.get<{
          meetings: meetingRecordType[];
          serverTimestamp?: number;
        }>("/api/meeting", {
          params: { roomId, _t: requestStartedAt },
        });

        // Discard stale response if a newer authoritative update landed after this request started (#31)
        if (requestStartedAt < latestAppliedTimestampRef.current) {
          return;
        }
        latestAppliedTimestampRef.current = Math.max(
          latestAppliedTimestampRef.current,
          res.data.serverTimestamp ?? Date.now()
        );

        const currentNow = Date.now();
        // Prune expired tombstones and merge so recent local/WebSocket call.ended states never flicker back (#31)
        localEndedTombstonesRef.current.forEach((entry, callId) => {
          if (entry.expiresAt <= currentNow) {
            localEndedTombstonesRef.current.delete(callId);
          }
        });

        const rawFetched = res.data.meetings || [];
        const fetched = rawFetched.map((m) => {
          const tombstone = localEndedTombstonesRef.current.get(m.streamCallId);
          if (tombstone && !m.endedAt) {
            return { ...m, endedAt: tombstone.endedAt, status: "ENDED" as const };
          }
          return m;
        });

        if (!hasInitializedRef.current) {
          for (const m of fetched) {
            if (deriveEffectiveMeetingStatus(m, currentNow) === "LIVE") {
              notifiedCallIdsRef.current.add(m.streamCallId);
            }
          }
          hasInitializedRef.current = true;
        } else {
          for (const m of fetched) {
            const isOngoing =
              !m.endedAt &&
              m.status !== "ENDED" &&
              m.status !== "CANCELLED" &&
              new Date(m.startsAt).getTime() <= currentNow + 5_000;
            if (isOngoing && !notifiedCallIdsRef.current.has(m.streamCallId)) {
              notifyTeammateOfLiveMeeting(m);
            }
          }
        }

        setMeetings(fetched);
        setNowMs(Date.now());
      } catch (error) {
        console.error("Could not sync room meetings:", error);
      } finally {
        inFlightRef.current = false;
        setIsLoading(false);
      }
    },
    [notifyTeammateOfLiveMeeting, roomId, user?.id]
  );

  const isInsideActiveCallRoute = Boolean(pathname?.includes("/meeting/"));
  const pollIntervalMs = isWsHealthy
    ? FALLBACK_POLL_HEALTHY_MS
    : FALLBACK_POLL_DEGRADED_MS;

  // Initial load + coordinated fallback reconciliation polling (paused during active video calls) (#32)
  useEffect(() => {
    if (!user?.id || !roomId) return;

    if (!hasInitializedRef.current) {
      void refreshMeetings();
    }

    if (isInsideActiveCallRoute) {
      return;
    }

    const interval = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void refreshMeetings({ silent: true });
      }
    }, pollIntervalMs);

    const handleFocus = () => {
      if (!pathnameRef.current?.includes("/meeting/")) {
        void refreshMeetings({ silent: true });
      }
    };
    const handleVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        !pathnameRef.current?.includes("/meeting/")
      ) {
        void refreshMeetings({ silent: true });
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [isInsideActiveCallRoute, pollIntervalMs, refreshMeetings, roomId, user?.id]);

  // Same-browser cross-tab synchronization via BroadcastChannel (#32)
  useEffect(() => {
    return subscribeRoomSync((msg) => {
      if (msg.roomId !== roomId) return;
      if (msg.type === "meeting-ended" && msg.streamCallId) {
        const endedIso = new Date().toISOString();
        localEndedTombstonesRef.current.set(msg.streamCallId, {
          endedAt: endedIso,
          expiresAt: Date.now() + LOCAL_END_TOMBSTONE_TTL_MS,
        });
        setMeetings((prev) =>
          prev.map((m) =>
            m.streamCallId === msg.streamCallId && !m.endedAt
              ? { ...m, endedAt: endedIso, status: "ENDED" }
              : m
          )
        );
      }
      void refreshMeetings({ silent: true });
    });
  }, [refreshMeetings, roomId]);

  // Keep roomAdminId synchronized if admin ownership is transferred in this or another tab
  useEffect(() => {
    return subscribeDataSync((msg) => {
      if (msg.roomId && msg.roomId !== roomId) return;
      if (msg.type === "room-updated" || msg.type === "members-changed") {
        void axios
          .get<roomType>("/api/room", { params: { id: roomId, _t: Date.now() } })
          .then((res) => {
            if (res.data?.id === roomId) {
              setRoomAdminId(res.data.admin ?? null);
            }
          })
          .catch(() => undefined);
      }
    });
  }, [roomId]);

  // Primary cross-device synchronization via Stream Video WebSocket events (#31, #32)
  useEffect(() => {
    if (!client || !roomId) return;

    const unsubscribe = client.on("all", (event: any) => {
      const type: string | undefined = event?.type;
      if (!type) return;

      if (type === "connection.ok" || type === "connection.recovered") {
        setIsWsHealthy(true);
      } else if (type === "connection.error") {
        setIsWsHealthy(false);
      }

      const relevantEvents = new Set([
        "call.notification",
        "call.created",
        "call.updated",
        "call.ended",
        "call.session_started",
        "call.session_ended",
        "connection.recovered",
      ]);
      if (!relevantEvents.has(type)) return;

      const eventRoomId: string | undefined = event?.call?.custom?.roomId;
      if (eventRoomId && eventRoomId !== roomId) return;

      const cid: string = event?.call_cid || "";
      const callId: string | undefined =
        event?.call?.id || (cid.includes(":") ? cid.split(":")[1] : undefined);

      if (type === "call.ended" && callId) {
        const endedIso = new Date().toISOString();
        latestAppliedTimestampRef.current = Date.now();
        localEndedTombstonesRef.current.set(callId, {
          endedAt: endedIso,
          expiresAt: Date.now() + LOCAL_END_TOMBSTONE_TTL_MS,
        });
        setMeetings((prev) =>
          prev.map((m) =>
            m.streamCallId === callId && !m.endedAt
              ? { ...m, endedAt: endedIso, status: "ENDED" }
              : m
          )
        );
      }

      if (!pathnameRef.current?.includes("/meeting/") || type === "call.ended") {
        void refreshMeetings({ silent: true });
      }
    });

    return () => {
      unsubscribe();
    };
  }, [client, refreshMeetings, roomId]);

  const upsertLocalMeeting = useCallback(
    (meeting: meetingRecordType) => {
      latestAppliedTimestampRef.current = Date.now();
      notifiedCallIdsRef.current.add(meeting.streamCallId);
      setMeetings((prev) => {
        const exists = prev.some(
          (m) => m.id === meeting.id || m.streamCallId === meeting.streamCallId
        );
        if (exists) {
          return prev.map((m) =>
            m.id === meeting.id || m.streamCallId === meeting.streamCallId ? meeting : m
          );
        }
        return [meeting, ...prev];
      });
      setNowMs(Date.now());
      broadcastRoomSync({
        type: "meeting-created",
        roomId,
        streamCallId: meeting.streamCallId,
      });
    },
    [roomId]
  );

  const canManageMeeting = useCallback(
    (meeting: meetingRecordType) => {
      if (!user?.id) return false;
      return meeting.createdById === user.id || roomAdminId === user.id;
    },
    [roomAdminId, user?.id]
  );

  const endMeeting = useCallback(
    async (streamCallId: string, options?: EndMeetingOptions): Promise<boolean> => {
      if (!roomId || !streamCallId) return false;
      setEndingCallId(streamCallId);

      const optimisticEndedAt = new Date().toISOString();
      let previousEndedAt: string | null | undefined;
      let previousStatus: meetingRecordType["status"];

      latestAppliedTimestampRef.current = Date.now();
      localEndedTombstonesRef.current.set(streamCallId, {
        endedAt: optimisticEndedAt,
        expiresAt: Date.now() + LOCAL_END_TOMBSTONE_TTL_MS,
      });

      setMeetings((prev) =>
        prev.map((m) => {
          if (m.streamCallId === streamCallId) {
            previousEndedAt = m.endedAt;
            previousStatus = m.status;
            return m.endedAt
              ? m
              : { ...m, endedAt: optimisticEndedAt, status: "ENDED" };
          }
          return m;
        })
      );

      try {
        if (options?.keepalive) {
          const res = await endMeetingKeepalive(roomId, streamCallId);
          if (!res.ok) throw new Error("Failed to end meeting");
          const data = (await res.json().catch(() => null)) as
            | { meeting?: meetingRecordType }
            | null;
          if (data?.meeting) {
            setMeetings((prev) =>
              prev.map((m) => (m.streamCallId === streamCallId ? data.meeting! : m))
            );
          }
          return true;
        }

        const res = await axios.patch<{ meeting: meetingRecordType }>("/api/meeting", {
          roomId,
          streamCallId,
        });
        const updated = res.data.meeting;
        setMeetings((prev) =>
          prev.map((m) =>
            m.streamCallId === streamCallId
              ? updated || { ...m, endedAt: optimisticEndedAt, status: "ENDED" }
              : m
          )
        );
        broadcastRoomSync({
          type: "meeting-ended",
          roomId,
          streamCallId,
        });
        return true;
      } catch (error: any) {
        localEndedTombstonesRef.current.delete(streamCallId);
        if (previousEndedAt === null) {
          setMeetings((prev) =>
            prev.map((m) =>
              m.streamCallId === streamCallId
                ? { ...m, endedAt: null, status: previousStatus }
                : m
            )
          );
        }
        if (!options?.silentError) {
          toast({
            title: error?.response?.data?.message || "Could not end the meeting.",
          });
        }
        return false;
      } finally {
        setEndingCallId((curr) => (curr === streamCallId ? null : curr));
      }
    },
    [roomId]
  );

  const endedCalls = useMemo(
    () =>
      meetings
        .filter((m) => {
          const status = deriveEffectiveMeetingStatus(m, nowMs);
          return status === "ENDED" || status === "CANCELLED";
        })
        .sort(
          (a, b) =>
            new Date(b.endedAt || b.startsAt).getTime() -
            new Date(a.endedAt || a.startsAt).getTime()
        ),
    [meetings, nowMs]
  );

  const ongoingCalls = useMemo(
    () =>
      meetings
        .filter((m) => deriveEffectiveMeetingStatus(m, nowMs) === "LIVE")
        .sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime()),
    [meetings, nowMs]
  );

  const upcomingCalls = useMemo(
    () =>
      meetings
        .filter((m) => deriveEffectiveMeetingStatus(m, nowMs) === "SCHEDULED")
        .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()),
    [meetings, nowMs]
  );

  const value = useMemo<RoomMeetingsContextValue>(
    () => ({
      roomId,
      roomAdminId,
      meetings,
      ongoingCalls,
      upcomingCalls,
      endedCalls,
      isLoading,
      endingCallId,
      refreshMeetings,
      upsertLocalMeeting,
      endMeeting,
      canManageMeeting,
    }),
    [
      canManageMeeting,
      endMeeting,
      endedCalls,
      endingCallId,
      isLoading,
      meetings,
      ongoingCalls,
      refreshMeetings,
      roomAdminId,
      roomId,
      upcomingCalls,
      upsertLocalMeeting,
    ]
  );

  return <RoomMeetingsContext.Provider value={value}>{children}</RoomMeetingsContext.Provider>;
};

export const useRoomMeetings = () => {
  const ctx = useContext(RoomMeetingsContext);
  if (!ctx) {
    throw new Error("useRoomMeetings must be used within a RoomMeetingsProvider");
  }
  return ctx;
};
