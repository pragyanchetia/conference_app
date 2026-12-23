"use client";

import { useEffect, useRef, useState } from "react";
import {
  DeviceSettings,
  VideoPreview,
  useCall,
  useCallStateHooks,
} from "@stream-io/video-react-sdk";
import { ArrowLeft, Check, Copy, Share2 } from "lucide-react";
import { Button } from "./ui/button";
import { toast } from "./ui/use-toast";
import { useRoomMeetings } from "@/providers/room-meetings-provider";
import { copyTextToClipboard, shareOrCopyMeetingLink } from "@/lib/share-meeting";

const MeetingSetup = ({
  setIsSetupComplete,
  meetingLink,
  meetingTitle,
  isMeetingHost,
  onHostExitAndEnd,
  onParticipantExit,
}: {
  setIsSetupComplete: (value: boolean) => void;
  meetingLink: string;
  meetingTitle?: string;
  isMeetingHost: boolean;
  onHostExitAndEnd: () => Promise<void>;
  onParticipantExit: () => void;
}) => {
  const call = useCall();
  const { meetings, refreshMeetings } = useRoomMeetings();
  const { useCallEndedAt } = useCallStateHooks();
  const callEndedAt = useCallEndedAt();

  const [isMicCamToggleOn, setIsMicCamToggleOn] = useState(false);
  const [isJoining, setIsJoining] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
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
          const rejected = results.some((r) => r.status === "rejected");
          if (!cancelled && rejected) {
            setDeviceWarning(
              "Camera or microphone permission was unavailable. You can still join with devices muted."
            );
          } else if (!cancelled) {
            setDeviceWarning(null);
          }
        }
      } catch {
        if (!cancelled) {
          setDeviceWarning("Could not access audio/video devices. Joining muted.");
        }
      }
    };

    void syncDevices();
    return () => {
      cancelled = true;
    };
  }, [isMicCamToggleOn, call]);

  // If a non-host participant is in the waiting room and the host backs out / ends the meeting,
  // exit the waiting room automatically across devices.
  useEffect(() => {
    if (!call || isMeetingHost) return;
    const unsubscribe = call.on("call.ended", () => {
      if (hasRemoteEndedRef.current) return;
      hasRemoteEndedRef.current = true;
      toast({ title: "The host ended this meeting." });
      void refreshMeetings({ silent: true });
      onParticipantExit();
    });
    return () => {
      unsubscribe();
    };
  }, [call, isMeetingHost, onParticipantExit, refreshMeetings]);

  const syncedEndedAt = meetings.find((m) => m.streamCallId === call?.id)?.endedAt;
  useEffect(() => {
    if (isMeetingHost || hasRemoteEndedRef.current) return;
    if (callEndedAt || syncedEndedAt) {
      hasRemoteEndedRef.current = true;
      toast({ title: "The host ended this meeting." });
      void refreshMeetings({ silent: true });
      onParticipantExit();
    }
  }, [callEndedAt, isMeetingHost, onParticipantExit, refreshMeetings, syncedEndedAt]);

  if (!call) {
    throw new Error("useStreamCall must be used within StreamCall component");
  }

  return (
    <div className="flex min-h-[calc(100vh-7rem)] w-full flex-col items-center justify-center gap-4 px-4 py-6 text-white">
      <div className="flex w-full max-w-[520px] items-center justify-between">
        <button
          type="button"
          disabled={isLeaving || isJoining}
          onClick={async () => {
            if (isLeaving) return;
            setIsLeaving(true);
            if (isMeetingHost) {
              await onHostExitAndEnd();
            } else {
              onParticipantExit();
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-dark-1 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-dark-3 hover:text-white disabled:opacity-50"
        >
          <ArrowLeft size={15} />
          {isMeetingHost
            ? isLeaving
              ? "Ending meeting..."
              : "Back to Room (End Meeting)"
            : "Back to Room"}
        </button>
        {isMeetingHost && (
          <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-300">
            Leaving ends call for all
          </span>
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
        <p className="max-w-md rounded-lg border border-amber-400/30 bg-amber-950/40 px-4 py-2 text-center text-xs text-amber-200">
          {deviceWarning}
        </p>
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
        disabled={isJoining || isLeaving}
        onClick={async () => {
          setIsJoining(true);
          try {
            await call.join();
            setIsSetupComplete(true);
          } catch (error) {
            console.error("Could not join meeting:", error);
            toast({
              title: "Could not join meeting",
              description: "Please verify your connection or permissions and try again.",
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
