"use client";

import { CallRecording, useStreamVideoClient } from "@stream-io/video-react-sdk";
import { useEffect, useMemo, useState } from "react";
import { useRoomMeetings } from "@/providers/room-meetings-provider";

export const useGetCalls = (mode: "ongoing" | "upcoming" | "ended" | "recordings") => {
  const {
    meetings,
    ongoingCalls,
    upcomingCalls,
    endedCalls,
    isLoading: isMeetingsLoading,
    endingCallId,
    endMeeting,
    canManageMeeting,
  } = useRoomMeetings();

  const [callRecordings, setCallRecordings] = useState<CallRecording[]>([]);
  const [isRecordingsLoading, setIsRecordingsLoading] = useState(mode === "recordings");
  const client = useStreamVideoClient();

  // Stable key of candidate call IDs so background meeting polls don't re-hammer Stream recordings API
  const recordingCandidateIdsKey = useMemo(
    () =>
      meetings
        .slice(0, 20)
        .map((m) => m.streamCallId)
        .join(","),
    [meetings]
  );

  useEffect(() => {
    if (mode !== "recordings") return;
    let cancelled = false;

    const loadRecordings = async () => {
      if (!client) {
        setIsRecordingsLoading(true);
        return;
      }
      if (isMeetingsLoading) return;

      const candidateIds = recordingCandidateIdsKey
        ? recordingCandidateIdsKey.split(",").filter(Boolean)
        : [];

      if (candidateIds.length === 0) {
        setCallRecordings([]);
        setIsRecordingsLoading(false);
        return;
      }

      setIsRecordingsLoading(true);
      try {
        const allRecordings: CallRecording[] = [];
        const chunkSize = 4;

        for (let i = 0; i < candidateIds.length; i += chunkSize) {
          if (cancelled) return;
          const chunk = candidateIds.slice(i, i + chunkSize);
          const results = await Promise.all(
            chunk.map(async (streamCallId) => {
              try {
                const call = client.call("default", streamCallId);
                const recResponse = await call.queryRecordings();
                return recResponse.recordings || [];
              } catch {
                return [];
              }
            })
          );
          allRecordings.push(...results.flat());
        }
        if (!cancelled) setCallRecordings(allRecordings);
      } finally {
        if (!cancelled) setIsRecordingsLoading(false);
      }
    };

    void loadRecordings();
    return () => {
      cancelled = true;
    };
  }, [client, isMeetingsLoading, mode, recordingCandidateIdsKey]);

  const isLoading =
    mode === "recordings" ? isMeetingsLoading || isRecordingsLoading : isMeetingsLoading;

  return {
    ongoingCalls,
    upcomingCalls,
    endedCalls,
    callRecordings,
    isLoading,
    endingCallId,
    endMeeting,
    canManageMeeting,
  };
};
