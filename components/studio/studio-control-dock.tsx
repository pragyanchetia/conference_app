"use client";

import {
  ReactionsButton,
  RecordCallButton,
  useCall,
  useCallStateHooks,
} from "@stream-io/video-react-sdk";
import {
  Hand,
  Lock,
  Mic,
  MicOff,
  MonitorStop,
  MonitorUp,
  PhoneOff,
  Presentation,
  Settings2,
  Target,
  Unlock,
  Video,
  VideoOff,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import EndCallButton from "@/components/end-call-button";
import { meetingRecordType } from "@/components/data-for-lists/data-list";
import { cn } from "@/lib/utils";
import { toast } from "@/components/ui/use-toast";
import type { StudioStageLayout } from "@/types/smart-board";

interface StudioControlDockProps {
  roomId: string;
  meetingRecord?: meetingRecordType | null;
  onHostEndForEveryone: (toastMessage?: string) => Promise<void>;
  onleave: boolean;
  setOnLeave: (v: boolean) => void;
  canRecordCall: boolean;
  isLocalPointerHolder: boolean;
  canLocalSpeak: boolean;
  canManageFloor: boolean;
  isMicMuted: boolean;
  isHandRaised: boolean;
  openFloor: boolean;
  stageLayout: StudioStageLayout;
  onChangeStageLayout: (layout: StudioStageLayout) => void;
  onToggleMic: () => void;
  onToggleHandRaise: () => void;
  onToggleOpenFloor: () => void;
  onMuteAllListeners: () => void;
  onPassPointer: (userId: string, userName: string) => void;
  onOpenDeviceSettings: () => void;
  onRequestLeave: () => void;
}

export default function StudioControlDock({
  roomId,
  meetingRecord,
  onHostEndForEveryone,
  onleave,
  setOnLeave,
  canRecordCall,
  isLocalPointerHolder,
  canLocalSpeak,
  canManageFloor,
  isMicMuted,
  isHandRaised,
  openFloor,
  stageLayout,
  onChangeStageLayout,
  onToggleMic,
  onToggleHandRaise,
  onToggleOpenFloor,
  onMuteAllListeners,
  onPassPointer,
  onOpenDeviceSettings,
  onRequestLeave,
}: StudioControlDockProps) {
  const call = useCall();
  const { useCameraState, useScreenShareState, useParticipants, useLocalParticipant } =
    useCallStateHooks();
  const { isMute: isCamMuted } = useCameraState();
  const { isMute: isScreenOff } = useScreenShareState();
  const participants = useParticipants();
  const localParticipant = useLocalParticipant();

  const isLocalScreenSharing = !isScreenOff;

  const handleToggleCamera = async () => {
    if (!call) return;
    try {
      if (isCamMuted) {
        await call.camera.enable();
      } else {
        await call.camera.disable();
      }
    } catch {
      toast({
        title: "Camera unavailable",
        description: "Check camera permissions or open Device Settings.",
      });
    }
  };

  const handleToggleScreenToBoard = async () => {
    if (!call) return;
    if (!isLocalPointerHolder) {
      toast({
        title: "Pointer required",
        description: "Ask for the Pointer to project your screen inside the Smart Board.",
      });
      return;
    }
    if (stageLayout === "grid") {
      onChangeStageLayout("board");
    }
    try {
      if (isLocalScreenSharing) {
        await call.screenShare.disable();
      } else {
        await call.screenShare.enable();
      }
    } catch {
      // User dismissed browser screen picker
    }
  };

  const otherParticipants = participants.filter(
    (p) => p.userId && p.userId !== localParticipant?.userId
  );

  return (
    <footer className="shrink-0 border-t border-white/10 bg-[#0d1118]/95 px-2.5 pb-[max(0.6rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur-md sm:px-5">
      <div className="mx-auto flex max-w-full flex-wrap items-center justify-center gap-2">
        {/* 1. Smart Microphone / Request Pointer-Mic Button */}
        <button
          type="button"
          onClick={onToggleMic}
          title={
            canLocalSpeak
              ? isMicMuted
                ? "Unmute microphone"
                : "Mute microphone"
              : "Microphone locked — click to request Pointer/Mic"
          }
          className={cn(
            "inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition sm:h-11 sm:px-4",
            canLocalSpeak
              ? !isMicMuted
                ? "bg-sky-400 text-slate-950 shadow-md hover:bg-sky-300"
                : "border border-white/15 bg-[#19202c] text-white hover:bg-[#222b3a]"
              : isHandRaised
              ? "border border-amber-400 bg-amber-400/20 text-amber-200 hover:bg-amber-400/30"
              : "border border-white/10 bg-[#151a24] text-slate-300 hover:border-amber-400/40 hover:text-white"
          )}
        >
          {canLocalSpeak ? (
            !isMicMuted ? (
              <>
                <Mic size={16} />
                <span className="hidden sm:inline">Mic Live</span>
              </>
            ) : (
              <>
                <MicOff size={16} className="text-rose-400" />
                <span className="hidden sm:inline">Muted</span>
              </>
            )
          ) : isHandRaised ? (
            <>
              <Hand size={15} className="text-amber-300" />
              <span>Requested</span>
            </>
          ) : (
            <>
              <Lock size={14} className="text-slate-400" />
              <span className="hidden xs:inline sm:inline">Request Mic</span>
            </>
          )}
        </button>

        {/* 2. Camera Button */}
        <button
          type="button"
          onClick={() => void handleToggleCamera()}
          aria-label={isCamMuted ? "Turn on camera" : "Turn off camera"}
          title={isCamMuted ? "Turn on camera" : "Turn off camera"}
          className={cn(
            "inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition sm:h-11",
            !isCamMuted
              ? "border border-white/15 bg-[#19202c] text-white hover:bg-[#222b3a]"
              : "border border-rose-500/30 bg-rose-950/40 text-rose-200 hover:bg-rose-950/60"
          )}
        >
          {!isCamMuted ? <Video size={16} /> : <VideoOff size={16} />}
          <span className="hidden lg:inline">{!isCamMuted ? "Camera" : "Cam Off"}</span>
        </button>

        {/* 3. Smart Board Toggle */}
        <button
          type="button"
          onClick={() =>
            onChangeStageLayout(stageLayout === "grid" ? "board" : "grid")
          }
          title={
            stageLayout === "grid" ? "Show Smart Board" : "Switch to Cinema Grid"
          }
          className={cn(
            "inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition sm:h-11",
            stageLayout !== "grid"
              ? "border border-sky-400/40 bg-sky-400/15 text-sky-300 hover:bg-sky-400/25"
              : "border border-white/15 bg-[#19202c] text-slate-200 hover:bg-[#222b3a]"
          )}
        >
          <Presentation size={16} />
          <span className="hidden md:inline">Smart Board</span>
        </button>

        {/* 4. Share Screen Inside Board (Desktop / Tablet) */}
        {isLocalPointerHolder && (
          <button
            type="button"
            onClick={() => void handleToggleScreenToBoard()}
            title="Share your screen inside the Smart Board"
            className={cn(
              "hidden h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition sm:inline-flex sm:h-11",
              isLocalScreenSharing
                ? "bg-amber-400 text-slate-950 hover:bg-amber-300"
                : "border border-white/15 bg-[#19202c] text-white hover:bg-[#222b3a]"
            )}
          >
            {isLocalScreenSharing ? (
              <>
                <MonitorStop size={16} />
                <span className="hidden lg:inline">Stop Screen</span>
              </>
            ) : (
              <>
                <MonitorUp size={16} />
                <span className="hidden lg:inline">Screen → Board</span>
              </>
            )}
          </button>
        )}

        {/* 5. Pointer & Floor Control Menu */}
        {canManageFloor ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-sky-400/35 bg-[#19202c] px-3.5 text-xs font-bold text-sky-200 transition hover:bg-[#222b3a] sm:h-11"
              >
                <Target size={15} className="text-sky-400" />
                <span className="hidden sm:inline">Pointer</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="center"
              className="w-60 border-white/10 bg-[#141923] text-white"
            >
              <DropdownMenuLabel className="text-xs text-slate-400">
                Floor &amp; Microphone Controls
              </DropdownMenuLabel>
              <DropdownMenuItem
                onClick={onToggleOpenFloor}
                className="cursor-pointer gap-2 text-xs focus:bg-white/10 focus:text-white"
              >
                {openFloor ? <Lock size={14} /> : <Unlock size={14} />}
                <span>
                  {openFloor
                    ? "Lock to Strict Pointer Mic"
                    : "Release All Mics (Open Floor)"}
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={onMuteAllListeners}
                className="cursor-pointer gap-2 text-xs focus:bg-white/10 focus:text-white"
              >
                <MicOff size={14} />
                <span>Mute All Listeners</span>
              </DropdownMenuItem>

              {otherParticipants.length > 0 ? (
                <>
                  <DropdownMenuSeparator className="bg-white/10" />
                  <DropdownMenuLabel className="text-xs text-slate-400">
                    Pass Pointer To…
                  </DropdownMenuLabel>
                  {otherParticipants.map((p) => {
                    const pName = p.name || p.userId || "Participant";
                    return (
                      <DropdownMenuItem
                        key={p.sessionId}
                        onClick={() => onPassPointer(p.userId, pName)}
                        className="cursor-pointer justify-between text-xs focus:bg-sky-400/20 focus:text-white"
                      >
                        <span className="truncate">{pName}</span>
                        <span className="text-[10px] font-bold text-sky-400">Pass →</span>
                      </DropdownMenuItem>
                    );
                  })}
                </>
              ) : (
                <>
                  <DropdownMenuSeparator className="bg-white/10" />
                  <div className="px-2 py-1.5 text-[11px] text-slate-400">
                    You currently hold the Pointer. Invite another member to pass floor &amp; board control.
                  </div>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <button
            type="button"
            onClick={onToggleHandRaise}
            className={cn(
              "inline-flex h-10 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition sm:h-11",
              isHandRaised
                ? "border-amber-400 bg-amber-500/20 text-amber-200"
                : "border-white/15 bg-[#19202c] text-slate-200 hover:bg-[#222b3a]"
            )}
          >
            <Hand size={15} />
            <span className="hidden sm:inline">
              {isHandRaised ? "Lower Hand" : "Ask for Pointer"}
            </span>
          </button>
        )}

        {/* 6. Stream Reactions & Optional Call Video Recording */}
        <div className="confo-mobile-dock flex items-center gap-1.5">
          <ReactionsButton />
          {canRecordCall && <RecordCallButton />}
        </div>

        {/* 7. Audio/Video Device Switcher */}
        <button
          type="button"
          onClick={onOpenDeviceSettings}
          aria-label="Audio and video device settings"
          title="Audio and video device settings"
          className="inline-flex size-10 items-center justify-center rounded-full border border-white/15 bg-[#19202c] text-slate-200 transition hover:bg-[#222b3a] sm:size-11"
        >
          <Settings2 size={17} />
        </button>

        {/* 8. Leave Call & Host End-for-Everyone */}
        <button
          type="button"
          onClick={onRequestLeave}
          aria-label="Leave meeting"
          title="Leave meeting"
          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-red-600 px-3.5 text-xs font-bold text-white shadow-md transition hover:bg-red-500 sm:h-11 sm:px-4"
        >
          <PhoneOff size={16} />
          <span className="hidden sm:inline">Leave</span>
        </button>

        <div className="hidden md:block">
          <EndCallButton
            roomId={roomId}
            meetingRecord={meetingRecord}
            onHostEndForEveryone={onHostEndForEveryone}
            onleave={onleave}
            setOnLeave={setOnLeave}
          />
        </div>
      </div>
    </footer>
  );
}
