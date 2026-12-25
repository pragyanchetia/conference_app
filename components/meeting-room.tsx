"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CallParticipantsList,
  CallingState,
  CancelCallButton,
  DeviceSettings,
  PaginatedGridLayout,
  ReactionsButton,
  RecordCallButton,
  ScreenShareButton,
  SpeakerLayout,
  ToggleAudioPublishingButton,
  ToggleVideoPublishingButton,
  useCall,
  useCallStateHooks,
} from "@stream-io/video-react-sdk";
import {
  Check,
  Copy,
  LayoutList,
  PhoneOff,
  RefreshCw,
  Settings2,
  Share2,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Button } from "./ui/button";
import Loader from "./Loader";
import EndCallButton from "./end-call-button";
import MobileCallGrid from "./mobile-call-grid";
import { meetingRecordType } from "./data-for-lists/data-list";
import useUser from "@/hooks/useUser";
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
  onHostEndForEveryone: (toastMessage?: string) => Promise<void>;
  onleave: boolean;
  setOnLeave: (onleave: boolean) => void;
}

const MeetingRoom = ({
  roomId,
  link,
  meetingTitle,
  meetingRecord,
  isMeetingHost,
  onHostEndForEveryone,
  onleave,
  setOnLeave,
}: MeetingProps) => {
  const router = useRouter();
  const call = useCall();
  const { user } = useUser();
  const { refreshMeetings, endingCallId, roomAdminId, endMeeting } = useRoomMeetings();

  const [layout, setLayout] = useState<CallLayoutType>("grid");
  const [showParticipants, setShowParticipants] = useState(false);
  const [showMobileDeviceModal, setShowMobileDeviceModal] = useState(false);
  const [showHostLeaveDialog, setShowHostLeaveDialog] = useState(false);
  const [isReconnectingManual, setIsReconnectingManual] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);

  const {
    useCallCallingState,
    useCallEndedAt,
    useCallBlockedUserIds,
    useParticipants,
    useLocalParticipant,
    useMicrophoneState,
    useCameraState,
  } = useCallStateHooks();
  const callingState = useCallCallingState();
  const callEndedAt = useCallEndedAt();
  const blockedUserIds = useCallBlockedUserIds();
  const participants = useParticipants();
  const localParticipant = useLocalParticipant();
  const { mediaStream: micStream } = useMicrophoneState();
  const { mediaStream: camStream } = useCameraState();

  const hasJoinedOnceRef = useRef(false);
  const hasExitedRef = useRef(false);
  const isEndingLocallyRef = useRef(false);
  const knownDeviceIdsRef = useRef<Set<string> | null>(null);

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

  // Track initial join and clean voluntary leave (#10, #26)
  useEffect(() => {
    if (callingState === CallingState.JOINED) {
      hasJoinedOnceRef.current = true;
    } else if (
      hasJoinedOnceRef.current &&
      !hasExitedRef.current &&
      (callingState === CallingState.LEFT || callingState === CallingState.IDLE)
    ) {
      hasExitedRef.current = true;
      void refreshMeetings({ silent: true });
      setOnLeave(true);
    }
  }, [callingState, refreshMeetings, setOnLeave]);

  // Immediately evict participant if removed/blocked by room admin during a live call (#3, #25)
  const evictRemovedMember = useCallback(() => {
    if (hasExitedRef.current) return;
    hasExitedRef.current = true;
    void call?.camera.disable().catch(() => undefined);
    void call?.microphone.disable().catch(() => undefined);
    void call?.leave().catch(() => undefined);
    toast({
      title: "Access revoked",
      description: "You were removed from this room by the room admin.",
    });
    router.replace(user?.id ? `/user/${user.id}` : "/");
  }, [call, router, user?.id]);

  useEffect(() => {
    const localId = localParticipant?.userId || user?.id;
    if (localId && Array.isArray(blockedUserIds) && blockedUserIds.includes(localId)) {
      evictRemovedMember();
    }
  }, [blockedUserIds, evictRemovedMember, localParticipant?.userId, user?.id]);

  useEffect(() => {
    if (!call) return;
    const unsubEnded = call.on("call.ended", () => {
      if (hasExitedRef.current) return;
      hasExitedRef.current = true;
      if (!isEndingLocallyRef.current) {
        toast({ title: "This meeting was ended by the host." });
      }
      void refreshMeetings({ silent: true });
      setOnLeave(true);
    });

    const unsubBlocked = call.on("call.blocked_user", (event: any) => {
      const blockedId = event?.user?.id ?? event?.user_id;
      const localId = localParticipant?.userId || user?.id;
      if (blockedId && localId && blockedId === localId) {
        evictRemovedMember();
      }
    });

    return () => {
      unsubEnded();
      unsubBlocked();
    };
  }, [call, evictRemovedMember, localParticipant?.userId, refreshMeetings, setOnLeave, user?.id]);

  useEffect(() => {
    if (callEndedAt && !hasExitedRef.current) {
      hasExitedRef.current = true;
      if (!isEndingLocallyRef.current) {
        toast({ title: "This meeting has ended." });
      }
      void refreshMeetings({ silent: true });
      setOnLeave(true);
    }
  }, [callEndedAt, refreshMeetings, setOnLeave]);

  // Detect USB headset / microphone / webcam disconnection mid-call (#28, #29)
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
      return;
    }

    let cancelled = false;
    const snapshotDevices = async (notifyOnRemoval: boolean) => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (cancelled) return;
        const currentIds = new Set(
          devices
            .filter(
              (d) =>
                Boolean(d.deviceId) &&
                (d.kind === "audioinput" || d.kind === "videoinput" || d.kind === "audiooutput")
            )
            .map((d) => `${d.kind}:${d.deviceId}`)
        );

        if (notifyOnRemoval && knownDeviceIdsRef.current) {
          let removedCount = 0;
          knownDeviceIdsRef.current.forEach((id) => {
            if (!currentIds.has(id)) removedCount += 1;
          });
          if (removedCount > 0) {
            toast({
              title: "Audio or video device disconnected",
              description:
                "A headset, microphone, or camera was unplugged. Open Device Settings if you need to pick another device.",
            });
          }
        }
        knownDeviceIdsRef.current = currentIds;
      } catch {
        // Ignore restricted device enumeration environments
      }
    };

    void snapshotDevices(false);
    const handleDeviceChange = () => {
      void snapshotDevices(true);
    };

    navigator.mediaDevices.addEventListener("devicechange", handleDeviceChange);
    return () => {
      cancelled = true;
      navigator.mediaDevices.removeEventListener("devicechange", handleDeviceChange);
    };
  }, []);

  // Watch active published tracks for abrupt hardware termination (`ended` event) (#29)
  useEffect(() => {
    const cleanups: Array<() => void> = [];

    const attachTrackEndedListener = (
      stream: MediaStream | undefined,
      label: "Microphone" | "Camera"
    ) => {
      if (!stream) return;
      for (const track of stream.getTracks()) {
        const handler = () => {
          toast({
            title: `${label} disconnected`,
            description: `Your active ${label.toLowerCase()} stopped sending media. Select another device in Device Settings.`,
          });
        };
        track.addEventListener("ended", handler);
        cleanups.push(() => track.removeEventListener("ended", handler));
      }
    };

    attachTrackEndedListener(micStream, "Microphone");
    attachTrackEndedListener(camStream, "Camera");

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [camStream, micStream]);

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

  // Leaves local WebRTC session while keeping the meeting running for others (#10)
  const performLeaveOnly = useCallback(async () => {
    if (hasExitedRef.current) return;
    hasExitedRef.current = true;
    setShowHostLeaveDialog(false);
    await call?.camera.disable().catch(() => undefined);
    await call?.microphone.disable().catch(() => undefined);
    await call?.leave().catch(() => undefined);
    void refreshMeetings({ silent: true });
    setOnLeave(true);
  }, [call, refreshMeetings, setOnLeave]);

  // Host departure policy (#10): if other participants are in the call, let the host choose
  // between leaving temporarily/individually vs ending the meeting for everyone.
  const handleRequestLeave = useCallback(() => {
    if (isMeetingHost && participants.length > 1) {
      setShowHostLeaveDialog(true);
      return;
    }
    void performLeaveOnly();
  }, [isMeetingHost, participants.length, performLeaveOnly]);

  const handleManualReconnect = useCallback(async () => {
    if (!call || isReconnectingManual) return;
    setIsReconnectingManual(true);
    try {
      await call.join();
      toast({ description: "Reconnected to the meeting." });
    } catch {
      toast({
        title: "Reconnection failed",
        description: "Check your internet connection and try again.",
      });
    } finally {
      setIsReconnectingManual(false);
    }
  }, [call, isReconnectingManual]);

  // Only show blocking loader BEFORE initial join; keep stage mounted across transient network blips (#26)
  if (!hasJoinedOnceRef.current && callingState !== CallingState.JOINED) {
    return <Loader />;
  }

  const isRoomAdmin = Boolean(
    localParticipant?.userId && roomAdminId && localParticipant.userId === roomAdminId
  );
  const isNonHostRoomAdmin = Boolean(!isMeetingHost && isRoomAdmin);
  const canRecordCall = Boolean(isMeetingHost || isRoomAdmin);

  const isReconnecting =
    callingState === CallingState.RECONNECTING || callingState === CallingState.MIGRATING;
  const isConnectionLost =
    callingState === CallingState.OFFLINE ||
    callingState === CallingState.RECONNECTING_FAILED;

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
      {/* Real-Time Connection Health Banner (#26) */}
      {(isReconnecting || isConnectionLost) && (
        <div
          role="status"
          aria-live="assertive"
          className={cn(
            "flex shrink-0 flex-wrap items-center justify-center gap-3 px-4 py-2 text-xs font-semibold",
            isConnectionLost
              ? "bg-red-950/90 text-red-200"
              : "bg-amber-950/90 text-amber-200"
          )}
        >
          <span className="inline-flex items-center gap-2">
            {isConnectionLost ? (
              <WifiOff size={14} />
            ) : (
              <RefreshCw size={14} className="animate-spin" />
            )}
            {isConnectionLost
              ? "Network connection lost. Audio and video are paused."
              : "Unstable internet connection — reconnecting automatically…"}
          </span>
          {isConnectionLost && (
            <button
              type="button"
              disabled={isReconnectingManual}
              onClick={() => void handleManualReconnect()}
              className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-white hover:bg-white/25 disabled:opacity-50"
            >
              {isReconnectingManual ? "Reconnecting..." : "Reconnect Now"}
            </button>
          )}
        </div>
      )}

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
          {(isMeetingHost || isNonHostRoomAdmin) && call && (
            <button
              type="button"
              onClick={async () => {
                isEndingLocallyRef.current = true;
                hasExitedRef.current = true;
                if (isMeetingHost) {
                  await onHostEndForEveryone("Meeting ended for everyone");
                  return;
                }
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

      {/* Mobile Device Switcher Modal (#28) */}
      <Dialog open={showMobileDeviceModal} onOpenChange={setShowMobileDeviceModal}>
        <DialogContent className="border-white/10 bg-dark-1 text-white">
          <DialogHeader>
            <DialogTitle>Switch Audio &amp; Video Devices</DialogTitle>
            <DialogDescription className="text-slate-400">
              Change your active camera, microphone, or speaker output without leaving the call.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-center py-4">
            <DeviceSettings />
          </div>
        </DialogContent>
      </Dialog>

      {/* Host Departure Choice Modal when other participants remain (#10) */}
      <Dialog open={showHostLeaveDialog} onOpenChange={setShowHostLeaveDialog}>
        <DialogContent className="border-white/10 bg-dark-1 text-white">
          <DialogHeader>
            <DialogTitle>Leave or end this meeting?</DialogTitle>
            <DialogDescription className="text-slate-400">
              There {participants.length - 1 === 1 ? "is 1 other person" : `are ${participants.length - 1} other participants`} still in this call. You can leave while keeping the call open, or end the meeting for everyone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowHostLeaveDialog(false)}
              className="border-white/15 bg-dark-3 text-white hover:bg-dark-4 hover:text-white"
            >
              Stay in Call
            </Button>
            <Button
              type="button"
              onClick={() => void performLeaveOnly()}
              className="bg-sky-400 font-semibold text-slate-950 hover:bg-sky-500"
            >
              Leave (Keep Running)
            </Button>
            <Button
              type="button"
              onClick={async () => {
                setShowHostLeaveDialog(false);
                isEndingLocallyRef.current = true;
                hasExitedRef.current = true;
                await onHostEndForEveryone("Meeting ended for everyone.");
              }}
              className="bg-red-600 font-semibold text-white hover:bg-red-700"
            >
              End for Everyone
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Phone / Mobile Single-Row Floating Control Dock */}
      <footer className="confo-mobile-dock shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1.5 md:hidden">
        <div className="mx-auto flex w-fit max-w-full items-center justify-center gap-2 rounded-full border border-white/10 bg-dark-1/95 px-3 py-2 shadow-2xl backdrop-blur-md">
          <ToggleAudioPublishingButton />
          <ToggleVideoPublishingButton />
          <ReactionsButton />
          {canRecordCall && <RecordCallButton />}

          <button
            type="button"
            aria-label="Switch microphone, speaker, or camera"
            title="Switch microphone, speaker, or camera"
            onClick={() => setShowMobileDeviceModal(true)}
            className="inline-flex size-11 items-center justify-center rounded-full bg-[#1e2228] text-white transition hover:bg-dark-4"
          >
            <Settings2 size={18} />
          </button>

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
            onClick={handleRequestLeave}
            aria-label="Leave meeting"
            title="Leave meeting"
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-red-600 px-3.5 text-xs font-bold text-white shadow-md transition hover:bg-red-500"
          >
            <PhoneOff size={18} />
          </button>
        </div>
      </footer>

      {/* Desktop Controls Bar (role-gated recording + non-destructive Leave) */}
      <footer className="hidden shrink-0 flex-wrap items-center justify-center gap-3 px-4 pb-3 pt-1 md:flex">
        <div className="str-video__call-controls flex items-center gap-2.5">
          <ToggleAudioPublishingButton />
          <ToggleVideoPublishingButton />
          <ScreenShareButton />
          <ReactionsButton />
          {canRecordCall && <RecordCallButton />}
          <CancelCallButton onClick={handleRequestLeave} />
        </div>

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
          onHostEndForEveryone={onHostEndForEveryone}
          onleave={onleave}
          setOnLeave={setOnLeave}
        />
      </footer>
    </section>
  );
};

export default MeetingRoom;
