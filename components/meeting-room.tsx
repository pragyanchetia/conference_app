"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CallParticipantsList,
  CallingState,
  DeviceSettings,
  ParticipantsAudio,
  useCall,
  useCallStateHooks,
} from "@stream-io/video-react-sdk";
import { RefreshCw, WifiOff, X } from "lucide-react";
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
import { meetingRecordType } from "./data-for-lists/data-list";
import useUser from "@/hooks/useUser";
import { usePointerFloorControl } from "@/hooks/usePointerFloorControl";
import { useSmartBoardSync } from "@/hooks/useSmartBoardSync";
import { cn } from "@/lib/utils";
import { toast } from "./ui/use-toast";
import { useRoomMeetings } from "@/providers/room-meetings-provider";
import { copyTextToClipboard, shareOrCopyMeetingLink } from "@/lib/share-meeting";
import StudioHeader from "./studio/studio-header";
import SmartBoard from "./studio/smart-board";
import ParticipantRail from "./studio/participant-rail";
import CinemaGrid from "./studio/cinema-grid";
import StudioControlDock from "./studio/studio-control-dock";
import type { StudioStageLayout } from "@/types/smart-board";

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

  const [stageLayout, setStageLayout] = useState<StudioStageLayout>("board");
  const [showRightRail, setShowRightRail] = useState(true);
  const [showParticipantsDrawer, setShowParticipantsDrawer] = useState(false);
  const [showDeviceModal, setShowDeviceModal] = useState(false);
  const [showHostLeaveDialog, setShowHostLeaveDialog] = useState(false);
  const [isReconnectingManual, setIsReconnectingManual] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [viewportEl, setViewportEl] = useState<HTMLElement | null>(null);

  const {
    useCallCallingState,
    useCallEndedAt,
    useCallBlockedUserIds,
    useParticipants,
    useRemoteParticipants,
    useLocalParticipant,
    useMicrophoneState,
    useCameraState,
  } = useCallStateHooks();

  const callingState = useCallCallingState();
  const callEndedAt = useCallEndedAt();
  const blockedUserIds = useCallBlockedUserIds();
  const participants = useParticipants();
  const remoteParticipants = useRemoteParticipants();
  const localParticipant = useLocalParticipant();
  const { mediaStream: micStream } = useMicrophoneState();
  const { mediaStream: camStream } = useCameraState();

  const hasJoinedOnceRef = useRef(false);
  const hasExitedRef = useRef(false);
  const isEndingLocallyRef = useRef(false);
  const knownDeviceIdsRef = useRef<Set<string> | null>(null);

  const localUserId = localParticipant?.userId || user?.id || "";
  const localUserName =
    localParticipant?.name || user?.name || user?.email || "Participant";

  const isRoomAdmin = Boolean(
    localUserId && roomAdminId && localUserId === roomAdminId
  );
  const isNonHostRoomAdmin = Boolean(!isMeetingHost && isRoomAdmin);
  const canRecordCall = Boolean(isMeetingHost || isRoomAdmin);

  const hostUserId =
    meetingRecord?.createdById ?? call?.state?.createdBy?.id ?? null;
  const hostUserName =
    meetingRecord?.createdBy?.name ||
    meetingRecord?.createdBy?.email ||
    call?.state?.createdBy?.name ||
    "Host";

  // Register viewport element with Stream SDK for adaptive video track quality
  useEffect(() => {
    if (!viewportEl || !call) return;
    const cleanup = call.setViewport(viewportEl);
    return () => cleanup();
  }, [call, viewportEl]);

  const pointerChangeBridgeRef = useRef<
    ((holderId: string, holderName: string) => void) | null
  >(null);

  const {
    floorState,
    pointerHolderId,
    pointerHolderName,
    isLocalPointerHolder,
    canLocalSpeak,
    canManageFloor,
    canOverrideAuthority,
    isHandRaised,
    isMicMuted,
    passPointer,
    reclaimPointer,
    toggleGuestMic,
    toggleOpenFloor,
    muteAllListeners,
    toggleHandRaise,
    toggleLocalMicrophone,
    updateLiveScreenPlacement,
  } = usePointerFloorControl({
    localUserId,
    localUserName,
    hostUserId,
    hostUserName,
    isMeetingHost,
    isRoomAdmin,
    onPointerChanged: (holderId, holderName) => {
      pointerChangeBridgeRef.current?.(holderId, holderName);
    },
  });

  const {
    elements,
    remoteLasers,
    isSaving,
    addElement,
    updateElement,
    deleteElement,
    undoLastElement,
    clearBoard,
    recordPointerPassEvent,
    broadcastLaserPoints,
    flushToServer,
  } = useSmartBoardSync({
    roomId,
    streamCallId: call?.id || meetingRecord?.streamCallId || "",
    meetingStartsAt: meetingRecord?.startsAt,
    localUserId,
    localUserName,
    canEditBoard: isLocalPointerHolder,
  });

  useEffect(() => {
    pointerChangeBridgeRef.current = recordPointerPassEvent;
  }, [recordPointerPassEvent]);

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
      void flushToServer();
      void refreshMeetings({ silent: true });
      setOnLeave(true);
    }
  }, [callingState, flushToServer, refreshMeetings, setOnLeave]);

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
    if (localUserId && Array.isArray(blockedUserIds) && blockedUserIds.includes(localUserId)) {
      evictRemovedMember();
    }
  }, [blockedUserIds, evictRemovedMember, localUserId]);

  useEffect(() => {
    if (!call) return;
    const unsubEnded = call.on("call.ended", () => {
      if (hasExitedRef.current) return;
      hasExitedRef.current = true;
      void flushToServer();
      if (!isEndingLocallyRef.current) {
        toast({ title: "This meeting was ended by the host." });
      }
      void refreshMeetings({ silent: true });
      setOnLeave(true);
    });

    const unsubBlocked = call.on("call.blocked_user", (event: any) => {
      const blockedId = event?.user?.id ?? event?.user_id;
      if (blockedId && localUserId && blockedId === localUserId) {
        evictRemovedMember();
      }
    });

    return () => {
      unsubEnded();
      unsubBlocked();
    };
  }, [call, evictRemovedMember, flushToServer, localUserId, refreshMeetings, setOnLeave]);

  useEffect(() => {
    if (callEndedAt && !hasExitedRef.current) {
      hasExitedRef.current = true;
      void flushToServer();
      if (!isEndingLocallyRef.current) {
        toast({ title: "This meeting has ended." });
      }
      void refreshMeetings({ silent: true });
      setOnLeave(true);
    }
  }, [callEndedAt, flushToServer, refreshMeetings, setOnLeave]);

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

  const performLeaveOnly = useCallback(async () => {
    if (hasExitedRef.current) return;
    hasExitedRef.current = true;
    setShowHostLeaveDialog(false);
    await flushToServer();
    await call?.camera.disable().catch(() => undefined);
    await call?.microphone.disable().catch(() => undefined);
    await call?.leave().catch(() => undefined);
    void refreshMeetings({ silent: true });
    setOnLeave(true);
  }, [call, flushToServer, refreshMeetings, setOnLeave]);

  const handleHostEndWithBoardFlush = useCallback(
    async (toastMsg?: string) => {
      await flushToServer();
      await onHostEndForEveryone(toastMsg);
    },
    [flushToServer, onHostEndForEveryone]
  );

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

  const isReconnecting =
    callingState === CallingState.RECONNECTING || callingState === CallingState.MIGRATING;
  const isConnectionLost =
    callingState === CallingState.OFFLINE ||
    callingState === CallingState.RECONNECTING_FAILED;

  return (
    <section
      ref={setViewportEl}
      className="fixed inset-0 z-[60] flex h-[100dvh] w-full flex-col overflow-hidden bg-[#070a0f] text-white"
    >
      {/* Keep remote audio mounted permanently across all layout switches */}
      <ParticipantsAudio participants={remoteParticipants} />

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

      {/* Full-Viewport Confo Studio Top Bar */}
      <StudioHeader
        meetingTitle={meetingTitle || "Live Meeting"}
        meetingStartsAt={meetingRecord?.startsAt}
        participantCount={participants.length}
        pointerHolderName={pointerHolderName}
        isLocalPointerHolder={isLocalPointerHolder}
        openFloor={floorState.openFloor}
        guestMicCount={floorState.allowedMicUserIds.length}
        handRaiseQueue={floorState.handRaiseQueue}
        canManageFloor={canManageFloor}
        canOverrideAuthority={canOverrideAuthority}
        stageLayout={stageLayout}
        onChangeStageLayout={setStageLayout}
        showRightRail={showRightRail}
        onToggleRightRail={() => setShowRightRail((prev) => !prev)}
        onShowParticipantsDrawer={() => setShowParticipantsDrawer((prev) => !prev)}
        onReclaimPointer={() => void reclaimPointer()}
        onPassPointer={(uid, uname) => void passPointer(uid, uname)}
        onAllowGuestMic={(uid, uname) => void toggleGuestMic(uid, uname)}
        copied={copied}
        onCopyLink={() => void handleCopyLink()}
        onShareLink={() => void handleShareLink()}
      />

      {/* Adaptive Studio Stage: Board Studio | 50/50 Split | Cinema Grid */}
      <div className="relative flex min-h-0 flex-1 flex-col gap-2.5 p-2 sm:p-3 md:flex-row">
        {stageLayout === "grid" ? (
          <CinemaGrid
            pointerHolderId={pointerHolderId}
            allowedMicUserIds={floorState.allowedMicUserIds}
            openFloor={floorState.openFloor}
            handRaiseQueue={floorState.handRaiseQueue}
            canManageFloor={canManageFloor}
            localUserId={localUserId}
            boardElementCount={elements.length}
            onOpenBoardStudio={() => setStageLayout("board")}
            onPassPointer={(uid, uname) => void passPointer(uid, uname)}
            onToggleGuestMic={(uid, uname) => void toggleGuestMic(uid, uname)}
          />
        ) : (
          <>
            {/* Smart Board Canvas Stage */}
            <div
              className={cn(
                "min-h-0 min-w-0",
                stageLayout === "split"
                  ? "flex-1 md:w-1/2"
                  : isMobileViewport
                  ? "flex-[1.65]"
                  : "flex-1"
              )}
            >
              <SmartBoard
                elements={elements}
                remoteLasers={remoteLasers}
                canEditBoard={isLocalPointerHolder}
                pointerHolderName={pointerHolderName}
                localUserId={localUserId}
                localUserName={localUserName}
                isSaving={isSaving}
                liveScreenPlacement={floorState.liveScreenPlacement}
                onUpdateLiveScreenPlacement={(p) => void updateLiveScreenPlacement(p)}
                onAddElement={addElement}
                onUpdateElement={updateElement}
                onDeleteElement={deleteElement}
                onUndo={undoLastElement}
                onClearBoard={clearBoard}
                onBroadcastLaser={broadcastLaserPoints}
              />
            </div>

            {/* Smart Participant Video Rail (Vertical right rail on desktop, horizontal strip on mobile, or 50% grid in Split mode) */}
            {(stageLayout === "split" || showRightRail || isMobileViewport) && (
              <div
                className={cn(
                  "min-h-0 shrink-0",
                  stageLayout === "split"
                    ? "flex-1 md:w-1/2"
                    : isMobileViewport
                    ? "h-36 w-full"
                    : "w-72 lg:w-80"
                )}
              >
                <ParticipantRail
                  pointerHolderId={pointerHolderId}
                  allowedMicUserIds={floorState.allowedMicUserIds}
                  openFloor={floorState.openFloor}
                  handRaiseQueue={floorState.handRaiseQueue}
                  canManageFloor={canManageFloor}
                  localUserId={localUserId}
                  compactHorizontal={isMobileViewport && stageLayout === "board"}
                  twoColumnGrid={stageLayout === "split"}
                  onPassPointer={(uid, uname) => void passPointer(uid, uname)}
                  onToggleGuestMic={(uid, uname) => void toggleGuestMic(uid, uname)}
                  onToggleOpenFloor={() => void toggleOpenFloor()}
                />
              </div>
            )}
          </>
        )}
      </div>

      {/* Mobile Slide-Up Drawer for Full Stream Participants List & Admin End-All */}
      {showParticipantsDrawer && (
        <div className="fixed inset-0 z-[70] flex flex-col justify-end bg-black/65 backdrop-blur-xs md:hidden">
          <button
            type="button"
            aria-label="Close participants drawer"
            onClick={() => setShowParticipantsDrawer(false)}
            className="flex-1"
          />
          <div className="flex h-[70dvh] w-full flex-col rounded-t-3xl border-t border-white/10 bg-[#141820] p-4 shadow-2xl">
            <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-white/20" />
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-sm font-bold text-white">
                Participants ({participants.length})
              </span>
              <div className="flex items-center gap-2">
                {(isMeetingHost || isNonHostRoomAdmin) && call && (
                  <button
                    type="button"
                    onClick={async () => {
                      isEndingLocallyRef.current = true;
                      hasExitedRef.current = true;
                      await flushToServer();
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
                    className="rounded-full bg-red-600 px-3 py-1 text-xs font-bold text-white hover:bg-red-500"
                  >
                    End Meeting for All
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowParticipantsDrawer(false)}
                  aria-label="Close participants"
                  className="rounded-full bg-dark-3 p-1.5 text-slate-300 hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <CallParticipantsList onClose={() => setShowParticipantsDrawer(false)} />
            </div>
          </div>
        </div>
      )}

      {/* Audio & Video Device Switcher Modal (#28) */}
      <Dialog open={showDeviceModal} onOpenChange={setShowDeviceModal}>
        <DialogContent className="border-white/10 bg-dark-1 text-white">
          <DialogHeader>
            <DialogTitle>Switch Audio &amp; Video Devices</DialogTitle>
            <DialogDescription className="text-slate-400">
              Change your active camera, microphone, or speaker output without leaving the studio.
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
              There{" "}
              {participants.length - 1 === 1
                ? "is 1 other person"
                : `are ${participants.length - 1} other participants`}{" "}
              still in this call. Your Smart Board recording is saved either way.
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
                await handleHostEndWithBoardFlush("Meeting ended for everyone.");
              }}
              className="bg-red-600 font-semibold text-white hover:bg-red-700"
            >
              End for Everyone
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Custom Studio Bottom Control Dock */}
      <StudioControlDock
        roomId={roomId}
        meetingRecord={meetingRecord}
        onHostEndForEveryone={handleHostEndWithBoardFlush}
        onleave={onleave}
        setOnLeave={setOnLeave}
        canRecordCall={canRecordCall}
        isLocalPointerHolder={isLocalPointerHolder}
        canLocalSpeak={canLocalSpeak}
        canManageFloor={canManageFloor}
        isMicMuted={isMicMuted}
        isHandRaised={isHandRaised}
        openFloor={floorState.openFloor}
        stageLayout={stageLayout}
        onChangeStageLayout={setStageLayout}
        onToggleMic={() => void toggleLocalMicrophone()}
        onToggleHandRaise={() => void toggleHandRaise()}
        onToggleOpenFloor={() => void toggleOpenFloor()}
        onMuteAllListeners={() => void muteAllListeners()}
        onPassPointer={(uid, uname) => void passPointer(uid, uname)}
        onOpenDeviceSettings={() => setShowDeviceModal(true)}
        onRequestLeave={handleRequestLeave}
      />
    </section>
  );
};

export default MeetingRoom;
