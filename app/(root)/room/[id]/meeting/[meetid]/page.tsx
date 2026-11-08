"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import axios from "axios";
import { StreamCall, StreamTheme } from "@stream-io/video-react-sdk";
import Loader from "@/components/Loader";
import MeetingRoom from "@/components/meeting-room";
import MeetingSetup from "@/components/meeting-setup";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { useGetCallById } from "@/hooks/useGetCallById";

const MeetingPage = () => {
  const params = useParams();
  const router = useRouter();
  const roomId = Array.isArray(params.id) ? params.id[0] : String(params.id ?? "");
  const meetingId = Array.isArray(params.meetid) ? params.meetid[0] : String(params.meetid ?? "");

  const [isAuthorizedCall, setIsAuthorizedCall] = useState<boolean | null>(null);
  const { call, isCallLoading } = useGetCallById(isAuthorizedCall === true ? meetingId : "");
  const [isSetupComplete, setIsSetupComplete] = useState(false);
  const [hasLeft, setHasLeft] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const verifyMeetingBelongsToRoom = async () => {
      try {
        await axios.get("/api/meeting", { params: { roomId, callId: meetingId } });
        if (!cancelled) setIsAuthorizedCall(true);
      } catch {
        if (!cancelled) setIsAuthorizedCall(false);
      }
    };
    if (roomId && meetingId) void verifyMeetingBelongsToRoom();
    return () => {
      cancelled = true;
    };
  }, [roomId, meetingId]);

  useEffect(() => {
    if (hasLeft) router.push(`/room/${roomId}`);
  }, [hasLeft, roomId, router]);

  if (isAuthorizedCall === null || (isAuthorizedCall && isCallLoading)) return <Loader />;

  if (!isAuthorizedCall) {
    return (
      <Alert className="m-6 border-red-400/30 bg-dark-1 text-white">
        <AlertTitle>This meeting was not found or does not belong to this room.</AlertTitle>
      </Alert>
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

  const link =
    typeof window !== "undefined"
      ? window.location.href
      : `/room/${roomId}/meeting/${meetingId}`;

  return (
    <main className="h-[calc(100vh-5rem)] w-full">
      <StreamCall call={call}>
        <StreamTheme>
          {!isSetupComplete ? (
            <MeetingSetup setIsSetupComplete={setIsSetupComplete} />
          ) : (
            <MeetingRoom
              roomId={roomId}
              link={link}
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
