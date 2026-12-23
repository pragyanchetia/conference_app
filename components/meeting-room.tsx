"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CallControls,
  CallParticipantsList,
  CallingState,
  PaginatedGridLayout,
  ReactionsButton,
  RecordCallButton,
  SpeakerLayout,
  ToggleAudioPublishingButton,
  ToggleVideoPublishingButton,
  useCall,
  useCallStateHooks,
} from "@stream-io/video-react-sdk";
import { Check, Copy, LayoutList, PhoneOff, Share2, Users, X } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import Loader from "./Loader";
import EndCallButton from "./end-call-button";
import MobileCallGrid from "./mobile-call-grid";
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
  const { refreshMeetings, endingCallId, roomAdminId, endMeeting } = useRoomMeetings();
  const [layout, setLayout] = useState<CallLayoutType>("grid");
  const [showParticipants, setShowParticipants] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);

  const {
    useCallCallingState,
    useCallEndedAt,
    useParticipants,
    useLocalParticipant,
  } = useCallStateHooks();
  const callingState = useCallCallingState();
  const callEndedAt = useCallEndedAt();
  const participants = useParticipants();
  const localParticipant = useLocalParticipant();

  const hasJoinedOnceRef = useRef(false);
  const hasExitedRef = useRef(false);
  const isEndingLocallyRef = useRef(false);

  // Track phone/mobile viewport so only one layout (MobileCallGrid vs Desktop Layout) mounts at a time
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mql = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobileViewport(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);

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

  const handleCopyLink = useCallback(async () => {
    const ok = await copyTextToClipboard(link);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
      toast({ description: "Meeting link copied." });
    }
  }, [link]);

  const handleShareLink = useCallback(async () => {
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
  }, [link, meetingTitle]);

  const handleLeaveCall = useCallback(async () => {
    if (hasExitedRef.current) return;
    hasExitedRef.current = true;
    if (isMeetingHost) {
      isEndingLocallyRef.current = true;
      await onHostExitAndEnd("You left — meeting ended for everyone.");
    } else {
      await call?.leave().catch(() => undefined);
      setOnLeave(true);
    }
  }, [call, isMeetingHost, onHostExitAndEnd, setOnLeave]);

  if (callingState !== CallingState.JOINED) return <Loader />;

  const isNonHostRoomAdmin = Boolean(
    !isMeetingHost &&
      localParticipant?.userId &&
      roomAdminId &&
      localParticipant.userId === roomAdminId
  );

  const renderDesktopCallLayout = () => {
    switch (layout) {
      case "speaker-right":
        return <SpeakerLayout participantsBarPosition="left" />;
      case "speaker-left":
        return <SpeakerLayout participantsBarPosition="right" />;
      default:
        return <PaginatedGridLayout />;
    }
  };

  return (
    <section className="fixed inset-x-0 bottom-0 top-20 z-30 flex flex-col overflow-hidden bg-[#0c0e11] text-white">
      {/* Compact Responsive Top Bar */}
      <header className="flex shrink-0 items-center justify-between gap-2 px-3 pb-1.5 pt-2.5 sm:px-6 sm:pt-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="relative flex size-2 shrink-0">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
          </span>
          <h1 className="truncate text-sm font-bold text-white sm:text-base">
            {meetingTitle || "Live Meeting"}
          </h1>
          <button
            type="button"
            onClick={() => setShowParticipants((prev) => !prev)}
            aria-label="View participants"
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-dark-1 px-2.5 py-1 text-xs font-semibold text-slate-300 hover:bg-dark-3 hover:text-white"
          >
            <Users size={12} className="text-sky-400" />
            <span>{participants.length}</span>
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <span className="hidden max-w-xs truncate rounded-full bg-dark-1 px-3 py-1 font-mono text-xs text-slate-400 lg:inline">
            {link}
          </span>
          <button
            type="button"
            onClick={() => void handleCopyLink()}
            className="inline-flex items-center gap-1 rounded-full bg-sky-400/15 px-2.5 py-1.5 text-xs font-semibold text-sky-300 transition hover:bg-sky-400/25"
          >
            {copied ? (
              <>
                <Check size={13} className="text-emerald-300" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy size={13} />
                <span>Copy</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => void handleShareLink()}
            className="inline-flex items-center gap-1 rounded-full bg-dark-1 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-dark-3"
          >
            <Share2 size={13} />
            <span className="hidden xs:inline sm:inline">Share</span>
          </button>
          {isNonHostRoomAdmin && call && (
            <button
              type="button"
              onClick={async () => {
                isEndingLocallyRef.current = true;
                hasExitedRef.current = true;
                const ok = await endMeeting(call.id);
                if (ok) {
                  await call.endCall().catch(() => undefined);
                  setOnLeave(true);
                  toast({ title: "Meeting ended for everyone" });
                } else {
                  hasExitedRef.current = false;
                }
              }}
              className="inline-flex items-center gap-1 rounded-full bg-red-600/90 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-600 md:hidden"
            >
              End All
            </button>
          )}
        </div>
      </header>

      {/* Main Video Stage */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2.5 py-1.5 sm:px-5 sm:py-2">
        {isMobileViewport ? (
          <div className="size-full">
            <MobileCallGrid onShareLink={() => void handleShareLink()} />
          </div>
        ) : (
          <>
            <div className="flex size-full max-w-[1160px] items-center justify-center">
              {renderDesktopCallLayout()}
            </div>
            <div
              className={cn("ml-3 hidden h-full max-h-[calc(100dvh-11rem)]", {
                "show-block": showParticipants,
              })}
            >
              <CallParticipantsList onClose={() => setShowParticipants(false)} />
            </div>
          </>
        )}
      </div>

      {/* Mobile Slide-Up Bottom Sheet for Participants */}
      {isMobileViewport && showParticipants && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/60 backdrop-blur-xs md:hidden">
          <button
            type="button"
            aria-label="Close participants drawer"
            onClick={() => setShowParticipants(false)}
            className="flex-1"
          />
          <div className="flex h-[68dvh] w-full flex-col rounded-t-3xl border-t border-white/10 bg-[#15181d] p-4 shadow-2xl">
            <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-white/20" />
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-sm font-bold text-white">
                Participants ({participants.length})
              </span>
              <button
                type="button"
                onClick={() => setShowParticipants(false)}
                aria-label="Close participants"
                className="rounded-full bg-dark-3 p-1.5 text-slate-300 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <CallParticipantsList onClose={() => setShowParticipants(false)} />
            </div>
          </div>
        </div>
      )}

      {/* Phone / Mobile Single-Row Floating Control Dock */}
      <footer className="confo-mobile-dock shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1.5 md:hidden">
        <div className="mx-auto flex w-fit max-w-full items-center justify-center gap-2.5 rounded-full border border-white/10 bg-dark-1/95 px-3.5 py-2 shadow-2xl backdrop-blur-md">
          <ToggleAudioPublishingButton />
          <ToggleVideoPublishingButton />
          <ReactionsButton />
          <RecordCallButton />

          <button
            type="button"
            aria-label="Toggle participants list"
            onClick={() => setShowParticipants((prev) => !prev)}
            className={cn(
              "relative inline-flex size-11 items-center justify-center rounded-full transition",
              showParticipants
                ? "bg-sky-400 text-dark-2"
                : "bg-[#1e2228] text-white hover:bg-dark-4"
            )}
          >
            <Users size={19} />
            <span
              className={cn(
                "absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full text-[10px] font-bold",
                showParticipants ? "bg-dark-2 text-sky-300" : "bg-sky-400 text-dark-2"
              )}
            >
              {participants.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleLeaveCall()}
            aria-label={isMeetingHost ? "End meeting for everyone" : "Leave meeting"}
            title={isMeetingHost ? "End meeting for everyone" : "Leave meeting"}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-red-600 px-4 text-xs font-bold text-white shadow-md transition hover:bg-red-500"
          >
            <PhoneOff size={18} />
            {isMeetingHost && <span>End</span>}
          </button>
        </div>
      </footer>

      {/* Desktop Controls Bar */}
      <footer className="hidden shrink-0 flex-wrap items-center justify-center gap-4 px-4 pb-3 pt-1 md:flex">
        <CallControls onLeave={() => void handleLeaveCall()} />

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
          className={cn(
            "cursor-pointer rounded-2xl px-4 py-2.5 transition",
            showParticipants
              ? "bg-sky-400 text-dark-2"
              : "bg-[#19232d] text-white hover:bg-[#4c535b]"
          )}
        >
          <Users size={20} />
        </button>

        <EndCallButton
          roomId={roomId}
          meetingRecord={meetingRecord}
          onHostExitAndEnd={onHostExitAndEnd}
          onleave={onleave}
          setOnLeave={setOnLeave}
        />
      </footer>
    </section>
  );
};

export default MeetingRoom;
