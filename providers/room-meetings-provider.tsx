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
import { meetingRecordType } from "@/components/data-for-lists/data-list";
import { ToastAction } from "@/components/ui/toast";
import { toast } from "@/components/ui/use-toast";
import {
  broadcastRoomSync,
  endMeetingKeepalive,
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

const POLL_INTERVAL_MS = 5_000;
const CLOCK_TICK_MS = 10_000;

export const RoomMeetingsProvider = ({
  roomId,
  roomAdminId,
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

  const [meetings, setMeetings] = useState<meetingRecordType[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [endingCallId, setEndingCallId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hasInitializedRef = useRef(false);
  const notifiedCallIdsRef = useRef<Set<string>>(new Set());
  const inFlightRef = useRef(false);
  const pathnameRef = useRef(pathname);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  // Reset tracking when switching rooms
  useEffect(() => {
    hasInitializedRef.current = false;
    notifiedCallIdsRef.current.clear();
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

      // Skip popup toast if the user is already inside this exact meeting route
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
      if (!options?.silent && !hasInitializedRef.current) {
        setIsLoading(true);
      }

      try {
        const res = await axios.get<{ meetings: meetingRecordType[] }>("/api/meeting", {
          params: { roomId, _t: Date.now() },
        });
        const fetched = res.data.meetings || [];
        const currentNow = Date.now();

        if (!hasInitializedRef.current) {
          // Seed currently existing calls so initial page mount doesn't spam historical toasts
          // (existing ongoing calls still display prominently in the live Home banner)
          for (const m of fetched) {
            if (!m.endedAt && new Date(m.startsAt).getTime() <= currentNow) {
              notifiedCallIdsRef.current.add(m.streamCallId);
            }
          }
          hasInitializedRef.current = true;
        } else {
          // Detect any newly started/created active meeting from another teammate
          for (const m of fetched) {
            const isOngoing = !m.endedAt && new Date(m.startsAt).getTime() <= currentNow + 5_000;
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

  // Initial load + 5s visible-tab polling + immediate focus/visibility revalidation
  useEffect(() => {
    if (!user?.id || !roomId) return;

    void refreshMeetings();

    const interval = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void refreshMeetings({ silent: true });
      }
    }, POLL_INTERVAL_MS);

    const handleFocus = () => {
      void refreshMeetings({ silent: true });
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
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
  }, [refreshMeetings, roomId, user?.id]);

  // Same-device cross-tab synchronization via BroadcastChannel
  useEffect(() => {
    return subscribeRoomSync((msg) => {
      if (msg.roomId === roomId) {
        void refreshMeetings({ silent: true });
      }
    });
  }, [refreshMeetings, roomId]);

  // Instant cross-device synchronization via Stream Video WebSocket events
  useEffect(() => {
    if (!client || !roomId) return;

    const unsubscribe = client.on("all", (event: any) => {
      const type: string | undefined = event?.type;
      if (!type) return;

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
        setMeetings((prev) =>
          prev.map((m) =>
            m.streamCallId === callId && !m.endedAt ? { ...m, endedAt: endedIso } : m
          )
        );
      }

      void refreshMeetings({ silent: true });
    });

    return () => {
      unsubscribe();
    };
  }, [client, refreshMeetings, roomId]);

  const upsertLocalMeeting = useCallback(
    (meeting: meetingRecordType) => {
      notifiedCallIdsRef.current.add(meeting.streamCallId);
      setMeetings((prev) => {
        const exists = prev.some((m) => m.id === meeting.id || m.streamCallId === meeting.streamCallId);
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

      // Optimistically mark endedAt immediately so Ongoing/Home/Previous update with zero lag
      setMeetings((prev) =>
        prev.map((m) => {
          if (m.streamCallId === streamCallId) {
            previousEndedAt = m.endedAt;
            return m.endedAt ? m : { ...m, endedAt: optimisticEndedAt };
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
              ? updated || { ...m, endedAt: optimisticEndedAt }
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
        // Roll back optimistic endedAt if server rejected the update
        if (previousEndedAt === null) {
          setMeetings((prev) =>
            prev.map((m) =>
              m.streamCallId === streamCallId ? { ...m, endedAt: null } : m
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

  // Only meetings ended by host/admin appear in Previous Meetings
  const endedCalls = useMemo(
    () =>
      meetings
        .filter((m) => Boolean(m.endedAt))
        .sort(
          (a, b) =>
            new Date(b.endedAt || b.startsAt).getTime() -
            new Date(a.endedAt || a.startsAt).getTime()
        ),
    [meetings]
  );

  // Ongoing meetings: started (instant or scheduled start time reached) and NOT ended by host
  const ongoingCalls = useMemo(
    () =>
      meetings
        .filter((m) => !m.endedAt && new Date(m.startsAt).getTime() <= nowMs)
        .sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime()),
    [meetings, nowMs]
  );

  // Upcoming meetings: future scheduled start time and NOT ended
  const upcomingCalls = useMemo(
    () =>
      meetings
        .filter((m) => !m.endedAt && new Date(m.startsAt).getTime() > nowMs)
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
