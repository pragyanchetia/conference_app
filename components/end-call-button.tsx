"use client";

import axios from "axios";
import { useCall, useCallStateHooks } from "@stream-io/video-react-sdk";
import { Button } from "./ui/button";
import { toast } from "./ui/use-toast";

export interface EndCallProps {
  roomId: string;
  onleave: boolean;
  setOnLeave: (onleave: boolean) => void;
}

const EndCallButton = ({ roomId, onleave, setOnLeave }: EndCallProps) => {
  const call = useCall();

  if (!call) {
    throw new Error("useStreamCall must be used within a StreamCall component.");
  }

  const { useLocalParticipant } = useCallStateHooks();
  const localParticipant = useLocalParticipant();

  const isMeetingOwner =
    localParticipant &&
    call.state.createdBy &&
    localParticipant.userId === call.state.createdBy.id;

  if (!isMeetingOwner) return null;

  const endCall = async () => {
    try {
      await call.endCall();
      await axios
        .patch("/api/meeting", { roomId, streamCallId: call.id })
        .catch(() => undefined);
      setOnLeave(!onleave);
      toast({ title: "Meeting ended for everyone" });
    } catch (error) {
      console.error("Could not end call:", error);
      toast({ title: "Could not end call. Please try again." });
    }
  };

  return (
    <Button onClick={endCall} className="bg-red-600 text-white hover:bg-red-700">
      End call for everyone
    </Button>
  );
};

export default EndCallButton;
