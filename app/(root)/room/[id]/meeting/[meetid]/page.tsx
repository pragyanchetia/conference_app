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
import { isMeetingJoinable } from "@/lib/meeting-lifecycle";
import { useRoomMeetings } from "@/providers/room-meetings-provider";
import { buildMeetingUrl } from "@/lib/share-meeting";

function stopLocalMediaPreview(call: Call | undefined) {
  if (!call) return;
  void call.camera.disable().catch(() => undefined);
  void call.microphone.disable().catch(() => undefined);
}

const MeetingPage = () => {
  const params = useParams();
  const router = useRouter();
  const { user } = useUser();
  const { meetings, endMeeting, refreshMeetings } = useRoomMeetings();

  const roomId = Array.isArray(params.id) ? params.id[0] : String(params.id ?? "");
  const meetingId = Array.isArray(params.meetid) ? params.meetid[0] : String(params.meetid ?? "");

  const [isAuthorizedCall, setIsAuthorizedCall] = useState<boolean | null>(null);
  const [authDenyReason, setAuthDenyReason] = useState<string | null>(null);
  const [meetingRecord, setMeetingRecord] = useState<meetingRecordType | null>(null);

  const cachedMeeting = useMemo(
    () => meetings.find((m) => m.streamCallId === meetingId) ?? null,
    [meetings, meetingId]
  );
  const effectiveMeeting = meetingRecord ?? cachedMeeting;

  const [wasAlreadyEndedOnEntry, setWasAlreadyEndedOnEntry] = useState(false);
  const shouldLoadStreamCall = isAuthorizedCall === true && !wasAlreadyEndedOnEntry;
  const { call, isCallLoading, callError, reloadCall } = useGetCallById(
    shouldLoadStreamCall ? meetingId : ""
  );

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

  const callRef = useRef<Call | undefined>(call);
  const hasEndedExplicitlyRef = useRef(false);

  useEffect(() => {
    callRef.current = call;
  }, [call]);

  // Initial server-side verification of room membership and meeting lifecycle state (#9, #19)
  useEffect(() => {
    let cancelled = false;
    const verifyMeetingBelongsToRoom = async () => {
      try {
        const res = await axios.get<{
          meeting: meetingRecordType;
          joinable?: boolean;
        }>("/api/meeting", {
          params: { roomId, callId: meetingId, _t: Date.now() },
        });
        if (!cancelled) {
          const fetched = res.data.meeting;
          setMeetingRecord(fetched);
          const joinable =
            typeof res.data.joinable === "boolean"
              ? res.data.joinable
              : isMeetingJoinable(fetched);
          if (!joinable || fetched?.endedAt) {
            setWasAlreadyEndedOnEntry(true);
          }
          setAuthDenyReason(null);
          setIsAuthorizedCall(true);
        }
      } catch (err: any) {
        if (!cancelled) {
          const status = err?.response?.status;
          setAuthDenyReason(
            status === 403
              ? "You are no longer a member of this room."
              : "This meeting was not found or does not belong to this room."
          );
          setIsAuthorizedCall(false);
        }
      }
    };
    if (roomId && meetingId) void verifyMeetingBelongsToRoom();
    return () => {
      cancelled = true;
    };
  }, [roomId, meetingId]);

  // Clean up local camera/mic hardware handles on unmount WITHOUT destroying the live meeting
  // so browser refresh (F5), transient disconnects, or lobby exits are completely non-destructive (#6, #10, #30).
  useEffect(() => {
    return () => {
      stopLocalMediaPreview(callRef.current);
    };
  }, []);

  // Re-validate on the server right before joining from the lobby (#9, #25)
  const verifyCanJoinOnServer = useCallback(async (): Promise<{
    allowed: boolean;
    reason?: string;
  }> => {
    try {
      const res = await axios.get<{
        meeting: meetingRecordType;
        joinable?: boolean;
      }>("/api/meeting", {
        params: { roomId, callId: meetingId, _t: Date.now() },
      });
      const fetched = res.data.meeting;
      setMeetingRecord(fetched);
      const joinable =
        typeof res.data.joinable === "boolean"
          ? res.data.joinable
          : isMeetingJoinable(fetched);
      if (!joinable || fetched?.endedAt) {
        setWasAlreadyEndedOnEntry(true);
        return {
          allowed: false,
          reason: "This meeting has already ended.",
        };
      }
      return { allowed: true };
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 403) {
        setIsAuthorizedCall(false);
        setAuthDenyReason("Your membership in this room was revoked.");
        return {
          allowed: false,
          reason: "You are no longer a member of this room.",
        };
      }
      return {
        allowed: false,
        reason: err?.response?.data?.message || "Could not verify meeting state. Please retry.",
      };
    }
  }, [meetingId, roomId]);

  // Promote SCHEDULED -> LIVE in MySQL once a member actually joins the call (#17)
  const handleJoinedCall = useCallback(() => {
    setIsSetupComplete(true);
    void axios
      .patch("/api/meeting", {
        roomId,
        streamCallId: meetingId,
        action: "activate",
      })
      .then((res) => {
        if (res.data?.meeting) setMeetingRecord(res.data.meeting);
      })
      .catch(() => undefined);
  }, [meetingId, roomId]);

  // Explicit "End Meeting for Everyone" action (only invoked when host/admin confirms ending) (#10, #20)
  const handleEndForEveryone = useCallback(
    async (toastMessage = "Meeting ended for everyone.") => {
      if (hasEndedExplicitlyRef.current) {
        setHasLeft(true);
        return;
      }
      hasEndedExplicitlyRef.current = true;
      stopLocalMediaPreview(callRef.current);

      const ok = await endMeeting(meetingId);
      if (!ok) {
        hasEndedExplicitlyRef.current = false;
        return;
      }
      await callRef.current?.endCall().catch(() => undefined);

      toast({ title: toastMessage });
      setHasLeft(true);
    },
    [endMeeting, meetingId]
  );

  // Non-destructive Leave: leaves local session while allowing remaining participants to continue (#10)
  const handleLeaveWithoutEnding = useCallback(() => {
    stopLocalMediaPreview(callRef.current);
    void refreshMeetings({ silent: true });
    setHasLeft(true);
  }, [refreshMeetings]);

  useEffect(() => {
    if (hasLeft) router.push(`/room/${roomId}`);
  }, [hasLeft, roomId, router]);

  if (isAuthorizedCall === null || (shouldLoadStreamCall && isCallLoading)) return <Loader />;

  if (!isAuthorizedCall) {
    return (
      <div className="mx-auto my-12 max-w-lg space-y-4 px-4">
        <Alert className="border-red-400/30 bg-dark-1 text-white">
          <AlertTitle>
            {authDenyReason || "This meeting was not found or does not belong to this room."}
          </AlertTitle>
        </Alert>
        <div className="flex justify-center">
          <Link href={user?.id ? `/user/${user.id}` : "/"}>
            <Button className="bg-sky-400 font-semibold text-dark-2 hover:bg-sky-500">
              Back to My Rooms
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  if (wasAlreadyEndedOnEntry || effectiveMeeting?.endedAt || effectiveMeeting?.status === "ENDED" || effectiveMeeting?.status === "CANCELLED") {
    return (
      <div className="mx-auto my-16 max-w-lg rounded-2xl border border-white/10 bg-dark-1 p-8 text-center text-white shadow-xl">
        <h1 className="text-2xl font-bold">This meeting has ended</h1>
        <p className="mt-2 text-sm text-slate-400">
          {effectiveMeeting?.title || "This meeting"} is closed and no longer accepting participants.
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
      <div className="mx-auto my-16 max-w-lg rounded-2xl border border-amber-400/20 bg-dark-1 p-8 text-center text-white shadow-xl">
        <h1 className="text-xl font-bold">Could not connect to the video service</h1>
        <p className="mt-2 text-sm text-slate-400">
          {callError || "A temporary network or video service issue prevented loading this call."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button
            type="button"
            onClick={reloadCall}
            className="bg-sky-400 font-semibold text-dark-2 hover:bg-sky-500"
          >
            Retry Connection
          </Button>
          <Link href={`/room/${roomId}`}>
            <Button className="bg-dark-3 text-white hover:bg-dark-4">Back to Room</Button>
          </Link>
        </div>
      </div>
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
              onJoinedCall={handleJoinedCall}
              onVerifyBeforeJoin={verifyCanJoinOnServer}
              meetingLink={link}
              meetingTitle={title}
              isMeetingHost={isMeetingHost}
              onEndForEveryone={() =>
                handleEndForEveryone("Meeting cancelled and ended for everyone.")
              }
              onExitLobby={handleLeaveWithoutEnding}
            />
          ) : (
            <MeetingRoom
              roomId={roomId}
              link={link}
              meetingTitle={title}
              meetingRecord={effectiveMeeting}
              isMeetingHost={isMeetingHost}
              onHostEndForEveryone={handleEndForEveryone}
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
