"use client";

import { useState } from "react";
import { useCall, useCallStateHooks } from "@stream-io/video-react-sdk";
import { Button } from "./ui/button";
import { toast } from "./ui/use-toast";
import { meetingRecordType } from "./data-for-lists/data-list";
import { useRoomMeetings } from "@/providers/room-meetings-provider";

export interface EndCallProps {
  roomId: string;
  meetingRecord?: meetingRecordType | null;
  onHostEndForEveryone?: (toastMessage?: string) => Promise<void>;
  onleave: boolean;
  setOnLeave: (onleave: boolean) => void;
}

const EndCallButton = ({
  meetingRecord,
  onHostEndForEveryone,
  setOnLeave,
}: EndCallProps) => {
  const call = useCall();
  const { roomAdminId, endMeeting } = useRoomMeetings();
  const [isEnding, setIsEnding] = useState(false);

  if (!call) {
    throw new Error("useStreamCall must be used within a StreamCall component.");
  }

  const { useLocalParticipant } = useCallStateHooks();
  const localParticipant = useLocalParticipant();

  const localUserId = localParticipant?.userId;
  const isMeetingHost = Boolean(
    localUserId &&
      ((call.state.createdBy && localUserId === call.state.createdBy.id) ||
        (meetingRecord?.createdById && localUserId === meetingRecord.createdById))
  );
  const isRoomAdmin = Boolean(localUserId && roomAdminId && localUserId === roomAdminId);

  if (!isMeetingHost && !isRoomAdmin) return null;

  const handleEndCall = async () => {
    if (isEnding) return;
    setIsEnding(true);
    try {
      if (isMeetingHost && onHostEndForEveryone) {
        await onHostEndForEveryone("Meeting ended for everyone");
        return;
      }
      const ok = await endMeeting(call.id);
      if (!ok) {
        setIsEnding(false);
        return;
      }
      await call.endCall().catch(() => undefined);
      setOnLeave(true);
      toast({ title: "Meeting ended for everyone" });
    } catch (error) {
      console.error("Could not end call:", error);
      toast({ title: "Could not end call. Please try again." });
    } finally {
      setIsEnding(false);
    }
  };

  return (
    <Button
      type="button"
      disabled={isEnding}
      onClick={handleEndCall}
      className="bg-red-600 text-white hover:bg-red-700"
    >
      {isEnding ? "Ending..." : "End call for everyone"}
    </Button>
  );
};

export default EndCallButton;
