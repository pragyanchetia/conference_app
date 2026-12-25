"use client";

import axios from "axios";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { roomRecordingType } from "@/components/data-for-lists/data-list";
import { useRoomMeetings } from "@/providers/room-meetings-provider";

export const useGetCalls = (
  mode: "ongoing" | "upcoming" | "ended" | "recordings",
  reloadTrigger = 0
) => {
  const params = useParams();
  const roomId = Array.isArray(params?.id) ? params.id[0] : String(params?.id ?? "");

  const {
    ongoingCalls,
    upcomingCalls,
    endedCalls,
    isLoading: isMeetingsLoading,
    endingCallId,
    refreshMeetings,
    endMeeting,
    canManageMeeting,
  } = useRoomMeetings();

  const [callRecordings, setCallRecordings] = useState<roomRecordingType[]>([]);
  const [recordingsError, setRecordingsError] = useState<string | null>(null);
  const [isRecordingsLoading, setIsRecordingsLoading] = useState(mode === "recordings");
  const [recordingsReloadNonce, setRecordingsReloadNonce] = useState(0);

  useEffect(() => {
    if (mode !== "recordings" || !roomId) return;
    let cancelled = false;

    const loadRecordings = async () => {
      setIsRecordingsLoading(true);
      setRecordingsError(null);
      try {
        // Authorized server-side recordings fetch (#23): verifies room membership on the server
        // and avoids 20x client-side Stream API calls.
        const res = await axios.get<{ recordings: roomRecordingType[] }>("/api/meeting", {
          params: { roomId, scope: "recordings", _t: Date.now() },
        });
        if (!cancelled) {
          setCallRecordings(res.data.recordings || []);
        }
      } catch (err: any) {
        if (!cancelled) {
          setCallRecordings([]);
          setRecordingsError(
            err?.response?.data?.message || "Could not load recordings right now."
          );
        }
      } finally {
        if (!cancelled) setIsRecordingsLoading(false);
      }
    };

    void loadRecordings();
    return () => {
      cancelled = true;
    };
  }, [mode, roomId, recordingsReloadNonce, reloadTrigger]);

  const refreshCalls = useCallback(async () => {
    await refreshMeetings({ silent: true });
    if (mode === "recordings") {
      setRecordingsReloadNonce((n) => n + 1);
    }
  }, [mode, refreshMeetings]);

  const isLoading =
    mode === "recordings"
      ? isRecordingsLoading && recordingsReloadNonce === 0 && reloadTrigger === 0
      : isMeetingsLoading;

  return {
    ongoingCalls,
    upcomingCalls,
    endedCalls,
    callRecordings,
    recordingsError,
    isLoading,
    endingCallId,
    refreshCalls,
    endMeeting,
    canManageMeeting,
  };
};
