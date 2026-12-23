"use client";

import { useEffect, useRef, useState } from "react";
import {
  CallControls,
  CallParticipantsList,
  CallingState,
  PaginatedGridLayout,
  SpeakerLayout,
  useCall,
  useCallStateHooks,
} from "@stream-io/video-react-sdk";
import { Check, Copy, LayoutList, Share2, Users } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import Loader from "./Loader";
import EndCallButton from "./end-call-button";
import { meetingRecordType } from "./data-for-lists/data-list";
import { cn } from "@/lib/utils";
import { toast } from "./ui/use-toast";
import { useRoomMeetings } from "@/providers/room-meetings-provider";
import { copyTextToClipboard, shareOrCopyMeetingLink } from "@/lib/share-meeting";

type CallLayoutType = "grid" | "speaker-left" | "speaker-right";

export interface MeetingProps {
  roomId: string;
  link: string;
  meetingTitle?: string;
  meetingRecord?: meetingRecordType | null;
  isMeetingHost: boolean;
  onHostExitAndEnd: (toastMessage?: string) => Promise<void>;
  onleave: boolean;
  setOnLeave: (onleave: boolean) => void;
}

const MeetingRoom = ({
  roomId,
  link,
  meetingTitle,
  meetingRecord,
  isMeetingHost,
  onHostExitAndEnd,
  onleave,
  setOnLeave,
}: MeetingProps) => {
  const call = useCall();
  const { refreshMeetings, endingCallId } = useRoomMeetings();
  const [layout, setLayout] = useState<CallLayoutType>("speaker-left");
  const [showParticipants, setShowParticipants] = useState(false);
  const [copied, setCopied] = useState(false);

  const { useCallCallingState, useCallEndedAt } = useCallStateHooks();
  const callingState = useCallCallingState();
  const callEndedAt = useCallEndedAt();
  const hasJoinedOnceRef = useRef(false);
  const hasExitedRef = useRef(false);
  const isEndingLocallyRef = useRef(false);

  useEffect(() => {
    isEndingLocallyRef.current = Boolean(call && endingCallId === call.id);
  }, [call, endingCallId]);

  useEffect(() => {
    if (callingState === CallingState.JOINED) {
      hasJoinedOnceRef.current = true;
    } else if (
      hasJoinedOnceRef.current &&
      !hasExitedRef.current &&
      (callingState === CallingState.LEFT || callingState === CallingState.IDLE)
    ) {
      hasExitedRef.current = true;
      if (isMeetingHost) {
        isEndingLocallyRef.current = true;
        void onHostExitAndEnd("You left — meeting ended for everyone.");
      } else {
        void refreshMeetings({ silent: true });
        setOnLeave(true);
      }
    }
  }, [callingState, isMeetingHost, onHostExitAndEnd, refreshMeetings, setOnLeave]);

  // Listen for remote host ending the call so all connected devices exit cleanly instead of hanging
  useEffect(() => {
    if (!call) return;
    const unsubscribe = call.on("call.ended", () => {
      if (hasExitedRef.current) return;
      hasExitedRef.current = true;
      if (!isEndingLocallyRef.current && !isMeetingHost) {
        toast({ title: "The host ended this meeting." });
      }
      void refreshMeetings({ silent: true });
      setOnLeave(true);
    });
    return () => {
      unsubscribe();
    };
  }, [call, isMeetingHost, refreshMeetings, setOnLeave]);

  useEffect(() => {
    if (callEndedAt && !hasExitedRef.current) {
      hasExitedRef.current = true;
      if (!isEndingLocallyRef.current && !isMeetingHost) {
        toast({ title: "This meeting has ended." });
      }
      void refreshMeetings({ silent: true });
      setOnLeave(true);
    }
  }, [callEndedAt, isMeetingHost, refreshMeetings, setOnLeave]);

  if (callingState !== CallingState.JOINED) return <Loader />;

  const renderCallLayout = () => {
    switch (layout) {
      case "grid":
        return <PaginatedGridLayout />;
      case "speaker-right":
        return <SpeakerLayout participantsBarPosition="left" />;
      default:
        return <SpeakerLayout participantsBarPosition="right" />;
    }
  };

  return (
    <section className="relative flex h-[calc(100vh-5rem)] w-full flex-col justify-between overflow-hidden pt-4 text-white">
      <div className="mx-auto flex max-w-[92vw] items-center gap-2.5 rounded-full bg-dark-1/90 px-4 py-2 text-xs sm:text-sm">
        <span className="max-w-[190px] truncate text-slate-300 sm:max-w-md">{link}</span>
        <button
          type="button"
          onClick={async () => {
            const ok = await copyTextToClipboard(link);
            if (ok) {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1600);
              toast({ description: "Meeting link copied." });
            }
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sky-400/20 px-2.5 py-1 text-xs font-medium text-sky-300 hover:bg-sky-400/30"
        >
          {copied ? (
            <>
              <Check size={13} className="text-emerald-300" /> Copied
            </>
          ) : (
            <>
              <Copy size={13} /> Copy
            </>
          )}
        </button>
        <button
          type="button"
          onClick={async () => {
            const outcome = await shareOrCopyMeetingLink({
              title: meetingTitle || "Confo Meeting",
              url: link,
            });
            if (outcome === "shared") toast({ description: "Meeting link shared." });
            else if (outcome === "copied") {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1600);
              toast({ description: "Meeting link copied." });
            }
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/20"
        >
          <Share2 size={13} /> Share
        </button>
      </div>

      <div className="relative flex size-full items-center justify-center px-4 pb-20">
        <div className="flex size-full max-w-[1040px] items-center">{renderCallLayout()}</div>
        <div
          className={cn("ml-3 hidden h-[calc(100vh-12rem)]", {
            "show-block": showParticipants,
          })}
        >
          <CallParticipantsList onClose={() => setShowParticipants(false)} />
        </div>
      </div>

      <div className="fixed bottom-3 left-0 flex w-full flex-wrap items-center justify-center gap-4 px-4">
        <CallControls
          onLeave={() => {
            hasExitedRef.current = true;
            if (isMeetingHost) {
              isEndingLocallyRef.current = true;
              void onHostExitAndEnd("You left — meeting ended for everyone.");
            } else {
              setOnLeave(true);
            }
          }}
        />

        <DropdownMenu>
          <div className="flex items-center">
            <DropdownMenuTrigger
              aria-label="Change call layout"
              className="cursor-pointer rounded-2xl bg-[#19232d] px-4 py-2.5 hover:bg-[#4c535b]"
            >
              <LayoutList size={20} className="text-white" />
            </DropdownMenuTrigger>
          </div>
          <DropdownMenuContent className="border-white/10 bg-dark-1 text-white">
            {["Grid", "Speaker-Left", "Speaker-Right"].map((item, index) => (
              <div key={item}>
                <DropdownMenuItem
                  className="cursor-pointer focus:bg-dark-4 focus:text-white"
                  onClick={() => setLayout(item.toLowerCase() as CallLayoutType)}
                >
                  {item}
                </DropdownMenuItem>
                {index < 2 && <DropdownMenuSeparator className="border-white/10" />}
              </div>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <button
          type="button"
          aria-label="Toggle participants list"
          onClick={() => setShowParticipants((prev) => !prev)}
          className="cursor-pointer rounded-2xl bg-[#19232d] px-4 py-2.5 hover:bg-[#4c535b]"
        >
          <Users size={20} className="text-white" />
        </button>

        <EndCallButton
          roomId={roomId}
          meetingRecord={meetingRecord}
          onHostExitAndEnd={onHostExitAndEnd}
          onleave={onleave}
          setOnLeave={setOnLeave}
        />
      </div>
    </section>
  );
};

export default MeetingRoom;
