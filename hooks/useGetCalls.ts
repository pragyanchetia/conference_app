"use client";

import { CallRecording, useStreamVideoClient } from "@stream-io/video-react-sdk";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import axios from "axios";
import useUser from "./useUser";
import { meetingRecordType } from "@/components/data-for-lists/data-list";

export const useGetCalls = (mode: "ended" | "upcoming" | "recordings") => {
  const [meetings, setMeetings] = useState<meetingRecordType[]>([]);
  const [callRecordings, setCallRecordings] = useState<CallRecording[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const client = useStreamVideoClient();
  const { user } = useUser();
  const params = useParams();
  const roomId = Array.isArray(params.id) ? params.id[0] : String(params.id ?? "");

  useEffect(() => {
    let cancelled = false;

    const loadCalls = async () => {
      if (!user?.id || !roomId) {
        setIsLoading(!user?.id);
        return;
      }
      // For recordings mode we also need the Stream client ready
      if (mode === "recordings" && !client) {
        setIsLoading(true);
        return;
      }

      setIsLoading(true);
      try {
        const res = await axios.get<{ meetings: meetingRecordType[] }>("/api/meeting", {
          params: { roomId },
        });
        if (cancelled) return;
        const roomMeetings = res.data.meetings || [];
        setMeetings(roomMeetings);

        // ONLY query Stream recordings when viewing the Recordings tab, with bounded concurrency (chunks of 4)
        if (mode === "recordings" && client && roomMeetings.length > 0) {
          const candidates = roomMeetings.slice(0, 20);
          const allRecordings: CallRecording[] = [];
          const chunkSize = 4;

          for (let i = 0; i < candidates.length; i += chunkSize) {
            if (cancelled) return;
            const chunk = candidates.slice(i, i + chunkSize);
            const results = await Promise.all(
              chunk.map(async (m) => {
                try {
                  const call = client.call("default", m.streamCallId);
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
        }
      } catch (error) {
        console.error("Could not load calls:", error);
        if (!cancelled) {
          setMeetings([]);
          setCallRecordings([]);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void loadCalls();
    return () => {
      cancelled = true;
    };
  }, [client, user?.id, roomId, mode]);

  const now = Date.now();
  const endedCalls = meetings.filter((m) => {
    const startMs = new Date(m.startsAt).getTime();
    return Boolean(m.endedAt) || startMs < now;
  });
  const upcomingCalls = meetings
    .filter((m) => {
      const startMs = new Date(m.startsAt).getTime();
      return !m.endedAt && startMs >= now;
    })
    .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());

  return { endedCalls, upcomingCalls, callRecordings, isLoading };
};
