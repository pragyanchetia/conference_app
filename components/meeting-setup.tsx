"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DeviceSettings,
  VideoPreview,
  useCall,
  useCallStateHooks,
} from "@stream-io/video-react-sdk";
import { ArrowLeft, Check, Copy, PhoneOff, RefreshCw, Share2 } from "lucide-react";
import { Button } from "./ui/button";
import { toast } from "./ui/use-toast";
import { useRoomMeetings } from "@/providers/room-meetings-provider";
import { copyTextToClipboard, shareOrCopyMeetingLink } from "@/lib/share-meeting";

function describeMediaDeviceError(error: unknown): string {
  const err = error as { name?: string; message?: string } | undefined;
  const name = String(err?.name ?? "");
  const msg = String(err?.message ?? "").toLowerCase();

  if (
    name === "NotAllowedError" ||
    name === "PermissionDeniedError" ||
    name === "SecurityError" ||
    msg.includes("permission") ||
    msg.includes("denied")
  ) {
    return "Camera or microphone permission is blocked. Allow access using the browser's address-bar permission icon, then click Retry Devices (or join muted).";
  }
  if (
    name === "NotFoundError" ||
    name === "DevicesNotFoundError" ||
    msg.includes("not found") ||
    msg.includes("requested device not found")
  ) {
    return "No camera or microphone was detected on this device. Connect a headset/webcam and click Retry Devices, or join with mic & camera off.";
  }
  if (
    name === "NotReadableError" ||
    name === "TrackStartError" ||
    msg.includes("in use") ||
    msg.includes("could not start")
  ) {
    return "Your camera or microphone is currently in use by another application. Close the other app and click Retry Devices, or join muted.";
  }
  return "Could not initialize camera or microphone. You can click Retry Devices or still join muted.";
}

const MeetingSetup = ({
  onJoinedCall,
  onVerifyBeforeJoin,
  meetingLink,
  meetingTitle,
  isMeetingHost,
  onEndForEveryone,
  onExitLobby,
}: {
  onJoinedCall: () => void;
  onVerifyBeforeJoin: () => Promise<{ allowed: boolean; reason?: string }>;
  meetingLink: string;
  meetingTitle?: string;
  isMeetingHost: boolean;
  onEndForEveryone: () => Promise<void>;
  onExitLobby: () => void;
}) => {
  const call = useCall();
  const { meetings, refreshMeetings } = useRoomMeetings();
  const { useCallEndedAt } = useCallStateHooks();
  const callEndedAt = useCallEndedAt();

  const [isMicCamToggleOn, setIsMicCamToggleOn] = useState(false);
  const [isJoining, setIsJoining] = useState(false);
  const [isEnding, setIsEnding] = useState(false);
  const [isRetryingDevices, setIsRetryingDevices] = useState(false);
  const [deviceRetryNonce, setDeviceRetryNonce] = useState(0);
  const [copied, setCopied] = useState(false);
  const [deviceWarning, setDeviceWarning] = useState<string | null>(null);
  const hasRemoteEndedRef = useRef(false);

  useEffect(() => {
    if (!call) return;
    let cancelled = false;

    const syncDevices = async () => {
      try {
        if (isMicCamToggleOn) {
          await Promise.allSettled([call.camera.disable(), call.microphone.disable()]);
          if (!cancelled) setDeviceWarning(null);
        } else {
          const results = await Promise.allSettled([
            call.camera.enable(),
            call.microphone.enable(),
          ]);
          const rejected = results.find(
            (r): r is PromiseRejectedResult => r.status === "rejected"
          );
          if (!cancelled && rejected) {
            setDeviceWarning(describeMediaDeviceError(rejected.reason));
          } else if (!cancelled) {
            setDeviceWarning(null);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setDeviceWarning(describeMediaDeviceError(err));
        }
      } finally {
        if (!cancelled) setIsRetryingDevices(false);
      }
    };

    void syncDevices();
    return () => {
      cancelled = true;
    };
  }, [isMicCamToggleOn, call, deviceRetryNonce]);

  const handleRetryDevices = useCallback(() => {
    setIsRetryingDevices(true);
    setIsMicCamToggleOn(false);
    setDeviceRetryNonce((n) => n + 1);
  }, []);

  // If another authorized user ends the meeting while we are in the lobby, exit cleanly
  useEffect(() => {
    if (!call) return;
    const unsubscribe = call.on("call.ended", () => {
      if (hasRemoteEndedRef.current) return;
      hasRemoteEndedRef.current = true;
      toast({ title: "This meeting has ended." });
      void refreshMeetings({ silent: true });
      onExitLobby();
    });
    return () => {
      unsubscribe();
    };
  }, [call, onExitLobby, refreshMeetings]);

  const syncedEndedAt = meetings.find((m) => m.streamCallId === call?.id)?.endedAt;
  useEffect(() => {
    if (hasRemoteEndedRef.current) return;
    if (callEndedAt || syncedEndedAt) {
      hasRemoteEndedRef.current = true;
      toast({ title: "This meeting has ended." });
      void refreshMeetings({ silent: true });
      onExitLobby();
    }
  }, [callEndedAt, onExitLobby, refreshMeetings, syncedEndedAt]);

  if (!call) {
    throw new Error("useStreamCall must be used within StreamCall component");
  }

  return (
    <div className="flex min-h-[calc(100vh-7rem)] w-full flex-col items-center justify-center gap-4 px-4 py-6 text-white">
      <div className="flex w-full max-w-[520px] flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={isEnding || isJoining}
          onClick={onExitLobby}
          className="inline-flex items-center gap-1.5 rounded-lg bg-dark-1 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-dark-3 hover:text-white disabled:opacity-50"
        >
          <ArrowLeft size={15} />
          Back to Room
        </button>
        {isMeetingHost && (
          <button
            type="button"
            disabled={isEnding || isJoining}
            onClick={async () => {
              if (isEnding) return;
              setIsEnding(true);
              await onEndForEveryone();
              setIsEnding(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/30 bg-red-950/40 px-3 py-2 text-xs font-semibold text-red-200 transition hover:bg-red-900/50 disabled:opacity-50"
          >
            <PhoneOff size={13} />
            {isEnding ? "Ending..." : "End Meeting for Everyone"}
          </button>
        )}
      </div>

      <div className="text-center">
        <h1 className="text-2xl font-bold">{meetingTitle || "Audio & Video Setup"}</h1>
        <p className="mt-1 text-xs text-slate-400">
          Check your camera and microphone, or share the meeting link before joining
        </p>
      </div>

      {/* Shareable link bar in setup lobby */}
      <div className="flex w-full max-w-[520px] flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-dark-1 px-3.5 py-2.5">
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-sky-300">
          {meetingLink}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={async () => {
              const ok = await copyTextToClipboard(meetingLink);
              if (ok) {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1600);
                toast({ title: "Meeting link copied." });
              }
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-dark-3 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-dark-4"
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
                url: meetingLink,
              });
              if (outcome === "shared") toast({ title: "Meeting link shared." });
              else if (outcome === "copied") {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1600);
                toast({ title: "Meeting link copied." });
              }
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-sky-400/20 px-2.5 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-400/30"
          >
            <Share2 size={13} /> Share
          </button>
        </div>
      </div>

      <div className="flex w-full max-w-[520px] flex-col items-center justify-center overflow-hidden rounded-xl bg-dark-1 p-3">
        <VideoPreview />
      </div>

      {deviceWarning && (
        <div className="flex max-w-[520px] flex-col items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-950/40 px-4 py-3 text-center text-xs text-amber-200">
          <p>{deviceWarning}</p>
          <button
            type="button"
            disabled={isRetryingDevices}
            onClick={handleRetryDevices}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400/20 px-3 py-1.5 font-semibold text-amber-100 transition hover:bg-amber-400/30 disabled:opacity-50"
          >
            <RefreshCw size={12} className={isRetryingDevices ? "animate-spin" : ""} />
            {isRetryingDevices ? "Retrying devices..." : "Retry Devices"}
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-center gap-4">
        <label className="flex cursor-pointer items-center justify-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={isMicCamToggleOn}
            onChange={(e) => setIsMicCamToggleOn(e.target.checked)}
          />
          Join with mic and camera off
        </label>
        <DeviceSettings />
      </div>

      <Button
        className="rounded-md bg-emerald-500 px-6 py-5 font-semibold text-slate-950 hover:bg-emerald-400"
        disabled={isJoining || isEnding}
        onClick={async () => {
          setIsJoining(true);
          try {
            // Re-validate room membership and ended status on the server before joining (#9, #25)
            const check = await onVerifyBeforeJoin();
            if (!check.allowed) {
              toast({
                title: "Cannot join meeting",
                description: check.reason || "This meeting is no longer available.",
              });
              return;
            }
            await call.join();
            onJoinedCall();
          } catch (error: any) {
            const msg = String(error?.message ?? "").toLowerCase();
            const isBlocked = msg.includes("blocked") || msg.includes("forbidden");
            toast({
              title: isBlocked ? "Access to this call was revoked" : "Could not join meeting",
              description: isBlocked
                ? "You no longer have permission to join this call."
                : "Please verify your internet connection or device permissions and try again.",
            });
          } finally {
            setIsJoining(false);
          }
        }}
      >
        {isJoining ? "JOINING..." : "JOIN MEETING"}
      </Button>
    </div>
  );
};

export default MeetingSetup;
