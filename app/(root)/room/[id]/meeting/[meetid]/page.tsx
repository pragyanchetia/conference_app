"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import axios from "axios";
import { Call, StreamCall, StreamTheme } from "@stream-io/video-react-sdk";
import Loader from "@/components/Loader";
import MeetingRoom from "@/components/meeting-room";
import MeetingSetup from "@/components/meeting-setup";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { meetingRecordType } from "@/components/data-for-lists/data-list";
import { toast } from "@/components/ui/use-toast";
import { useGetCallById } from "@/hooks/useGetCallById";
import useUser from "@/hooks/useUser";
import { useRoomMeetings } from "@/providers/room-meetings-provider";
import { buildMeetingUrl, endMeetingKeepalive } from "@/lib/share-meeting";

// Module-level timer map prevents React 18 Strict Mode's immediate remount cycle from prematurely ending a call
const pendingHostExitTimers = new Map<string, ReturnType<typeof setTimeout>>();

function stopLocalMediaPreview(call: Call | undefined) {
  if (!call) return;
  void call.camera.disable().catch(() => undefined);
  void call.microphone.disable().catch(() => undefined);
}

const MeetingPage = () => {
  const params = useParams();
  const router = useRouter();
  const { user } = useUser();
  const { meetings, endMeeting } = useRoomMeetings();

  const roomId = Array.isArray(params.id) ? params.id[0] : String(params.id ?? "");
  const meetingId = Array.isArray(params.meetid) ? params.meetid[0] : String(params.meetid ?? "");

  const [isAuthorizedCall, setIsAuthorizedCall] = useState<boolean | null>(null);
  const [meetingRecord, setMeetingRecord] = useState<meetingRecordType | null>(null);

  const cachedMeeting = useMemo(
    () => meetings.find((m) => m.streamCallId === meetingId) ?? null,
    [meetings, meetingId]
  );
  const effectiveMeeting = meetingRecord ?? cachedMeeting;

  // Only suppress initial Stream load before entering setup if the meeting was ALREADY ended on entry
  const [wasAlreadyEndedOnEntry, setWasAlreadyEndedOnEntry] = useState(false);
  const shouldLoadStreamCall = isAuthorizedCall === true && !wasAlreadyEndedOnEntry;
  const { call, isCallLoading } = useGetCallById(shouldLoadStreamCall ? meetingId : "");

  const [isSetupComplete, setIsSetupComplete] = useState(false);
  const [hasLeft, setHasLeft] = useState(false);

  const isMeetingHost = useMemo(() => {
    if (!user?.id) return false;
    if (effectiveMeeting?.createdById && effectiveMeeting.createdById === user.id) {
      return true;
    }
    if (call?.state?.createdBy?.id && call.state.createdBy.id === user.id) {
      return true;
    }
    return false;
  }, [call?.state?.createdBy?.id, effectiveMeeting?.createdById, user?.id]);

  // Refs keep latest values accessible inside unmount & pagehide listeners without re-triggering effects
  const isMeetingHostRef = useRef(isMeetingHost);
  const hasAutoEndedOrExplicitlyEndedRef = useRef(false);
  const wasAlreadyEndedRef = useRef(false);
  const callRef = useRef<Call | undefined>(call);
  const endMeetingRef = useRef(endMeeting);

  useEffect(() => {
    isMeetingHostRef.current = isMeetingHost;
  }, [isMeetingHost]);

  useEffect(() => {
    callRef.current = call;
  }, [call]);

  useEffect(() => {
    endMeetingRef.current = endMeeting;
  }, [endMeeting]);

  useEffect(() => {
    let cancelled = false;
    const verifyMeetingBelongsToRoom = async () => {
      try {
        const res = await axios.get<{ meeting: meetingRecordType }>("/api/meeting", {
          params: { roomId, callId: meetingId, _t: Date.now() },
        });
        if (!cancelled) {
          const fetched = res.data.meeting;
          setMeetingRecord(fetched);
          if (fetched?.endedAt) {
            wasAlreadyEndedRef.current = true;
            setWasAlreadyEndedOnEntry(true);
          }
          setIsAuthorizedCall(true);
        }
      } catch {
        if (!cancelled) setIsAuthorizedCall(false);
      }
    };
    if (roomId && meetingId) void verifyMeetingBelongsToRoom();
    return () => {
      cancelled = true;
    };
  }, [roomId, meetingId]);

  // Explicit host exit handler (used by Waiting Room Back button, Active Call Leave button, and End Call button)
  const handleHostExitAndEnd = useCallback(
    async (toastMessage = "You left — meeting ended for everyone.") => {
      if (hasAutoEndedOrExplicitlyEndedRef.current) {
        setHasLeft(true);
        return;
      }
      hasAutoEndedOrExplicitlyEndedRef.current = true;
      stopLocalMediaPreview(callRef.current);

      await endMeetingRef.current(meetingId, { keepalive: true, silentError: true });
      await callRef.current?.endCall().catch(() => undefined);

      toast({ title: toastMessage });
      setHasLeft(true);
    },
    [meetingId]
  );

  const handleParticipantExit = useCallback(() => {
    stopLocalMediaPreview(callRef.current);
    setHasLeft(true);
  }, []);

  // Automatically end the meeting if the host backs out (Browser Back / route change) or closes the tab,
  // whether they are in the Waiting Room (MeetingSetup) or inside the Active Call (MeetingRoom).
  useEffect(() => {
    if (!roomId || !meetingId) return;

    // Cancel any pending Strict-Mode unmount timer if this component immediately remounted
    const existingTimer = pendingHostExitTimers.get(meetingId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      pendingHostExitTimers.delete(meetingId);
    }

    const handlePageHide = () => {
      if (
        !isMeetingHostRef.current ||
        hasAutoEndedOrExplicitlyEndedRef.current ||
        wasAlreadyEndedRef.current
      ) {
        return;
      }
      hasAutoEndedOrExplicitlyEndedRef.current = true;
      stopLocalMediaPreview(callRef.current);
      void endMeetingKeepalive(roomId, meetingId).catch(() => undefined);
    };

    window.addEventListener("pagehide", handlePageHide);

    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      stopLocalMediaPreview(callRef.current);

      if (
        !isMeetingHostRef.current ||
        hasAutoEndedOrExplicitlyEndedRef.current ||
        wasAlreadyEndedRef.current
      ) {
        return;
      }

      const timer = setTimeout(() => {
        pendingHostExitTimers.delete(meetingId);
        if (hasAutoEndedOrExplicitlyEndedRef.current || wasAlreadyEndedRef.current) return;
        hasAutoEndedOrExplicitlyEndedRef.current = true;

        void endMeetingRef
          .current(meetingId, { keepalive: true, silentError: true })
          .then((ended) => {
            if (ended) {
              toast({ title: "Host left — meeting ended automatically." });
            }
          });
        void callRef.current?.endCall().catch(() => undefined);
      }, 80);

      pendingHostExitTimers.set(meetingId, timer);
    };
  }, [roomId, meetingId]);

  useEffect(() => {
    if (hasLeft) router.push(`/room/${roomId}`);
  }, [hasLeft, roomId, router]);

  if (isAuthorizedCall === null || (shouldLoadStreamCall && isCallLoading)) return <Loader />;

  if (!isAuthorizedCall) {
    return (
      <Alert className="m-6 border-red-400/30 bg-dark-1 text-white">
        <AlertTitle>This meeting was not found or does not belong to this room.</AlertTitle>
      </Alert>
    );
  }

  if (wasAlreadyEndedOnEntry && effectiveMeeting?.endedAt) {
    return (
      <div className="mx-auto my-16 max-w-lg rounded-2xl border border-white/10 bg-dark-1 p-8 text-center text-white shadow-xl">
        <h1 className="text-2xl font-bold">This meeting has ended</h1>
        <p className="mt-2 text-sm text-slate-400">
          {effectiveMeeting.title} was ended by the host and moved to Previous Meetings.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href={`/room/${roomId}/previous/${meetingId}`}>
            <Button className="bg-sky-400 font-semibold text-dark-2 hover:bg-sky-500">
              View Meeting Details
            </Button>
          </Link>
          <Link href={`/room/${roomId}`}>
            <Button className="bg-dark-3 text-white hover:bg-dark-4">Back to Room Home</Button>
          </Link>
        </div>
      </div>
    );
  }

  if (!call) {
    return (
      <p className="p-8 text-center text-xl font-semibold text-white">
        This meeting could not be loaded from the video service.
      </p>
    );
  }

  const meetingRoomId = (call.state.custom as { roomId?: string } | undefined)?.roomId;
  if (meetingRoomId && meetingRoomId !== roomId) {
    return (
      <Alert className="m-6 border-red-400/30 bg-dark-1 text-white">
        <AlertTitle>This meeting does not belong to this room.</AlertTitle>
      </Alert>
    );
  }

  const link = buildMeetingUrl(roomId, meetingId);
  const title = effectiveMeeting?.title || "Live Meeting";

  return (
    <main className="h-[calc(100vh-5rem)] w-full">
      <StreamCall call={call}>
        <StreamTheme>
          {!isSetupComplete ? (
            <MeetingSetup
              setIsSetupComplete={setIsSetupComplete}
              meetingLink={link}
              meetingTitle={title}
              isMeetingHost={isMeetingHost}
              onHostExitAndEnd={() =>
                handleHostExitAndEnd("Left waiting room — meeting ended for everyone.")
              }
              onParticipantExit={handleParticipantExit}
            />
          ) : (
            <MeetingRoom
              roomId={roomId}
              link={link}
              meetingTitle={title}
              meetingRecord={effectiveMeeting}
              isMeetingHost={isMeetingHost}
              onHostExitAndEnd={handleHostExitAndEnd}
              onleave={hasLeft}
              setOnLeave={setHasLeft}
            />
          )}
        </StreamTheme>
      </StreamCall>
    </main>
  );
};

export default MeetingPage;
