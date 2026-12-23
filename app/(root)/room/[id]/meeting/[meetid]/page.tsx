"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import axios from "axios";
import { StreamCall, StreamTheme } from "@stream-io/video-react-sdk";
import Loader from "@/components/Loader";
import MeetingRoom from "@/components/meeting-room";
import MeetingSetup from "@/components/meeting-setup";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { meetingRecordType } from "@/components/data-for-lists/data-list";
import { useGetCallById } from "@/hooks/useGetCallById";
import { buildMeetingUrl } from "@/lib/share-meeting";

const MeetingPage = () => {
  const params = useParams();
  const router = useRouter();
  const roomId = Array.isArray(params.id) ? params.id[0] : String(params.id ?? "");
  const meetingId = Array.isArray(params.meetid) ? params.meetid[0] : String(params.meetid ?? "");

  const [isAuthorizedCall, setIsAuthorizedCall] = useState<boolean | null>(null);
  const [meetingRecord, setMeetingRecord] = useState<meetingRecordType | null>(null);
  const shouldLoadStreamCall = isAuthorizedCall === true && !meetingRecord?.endedAt;
  const { call, isCallLoading } = useGetCallById(shouldLoadStreamCall ? meetingId : "");
  const [isSetupComplete, setIsSetupComplete] = useState(false);
  const [hasLeft, setHasLeft] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const verifyMeetingBelongsToRoom = async () => {
      try {
        const res = await axios.get<{ meeting: meetingRecordType }>("/api/meeting", {
          params: { roomId, callId: meetingId, _t: Date.now() },
        });
        if (!cancelled) {
          setMeetingRecord(res.data.meeting);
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

  if (meetingRecord?.endedAt) {
    return (
      <div className="mx-auto my-16 max-w-lg rounded-2xl border border-white/10 bg-dark-1 p-8 text-center text-white shadow-xl">
        <h1 className="text-2xl font-bold">This meeting has ended</h1>
        <p className="mt-2 text-sm text-slate-400">
          {meetingRecord.title} was ended by the host and moved to Previous Meetings.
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
  const title = meetingRecord?.title || "Live Meeting";

  return (
    <main className="h-[calc(100vh-5rem)] w-full">
      <StreamCall call={call}>
        <StreamTheme>
          {!isSetupComplete ? (
            <MeetingSetup
              setIsSetupComplete={setIsSetupComplete}
              meetingLink={link}
              meetingTitle={title}
            />
          ) : (
            <MeetingRoom
              roomId={roomId}
              link={link}
              meetingTitle={title}
              meetingRecord={meetingRecord}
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
