"use client";

import { useEffect, useState } from "react";
import { DeviceSettings, VideoPreview, useCall } from "@stream-io/video-react-sdk";
import { Button } from "./ui/button";
import { toast } from "./ui/use-toast";

const MeetingSetup = ({
  setIsSetupComplete,
}: {
  setIsSetupComplete: (value: boolean) => void;
}) => {
  const call = useCall();
  const [isMicCamToggleOn, setIsMicCamToggleOn] = useState(false);
  const [isJoining, setIsJoining] = useState(false);
  const [deviceWarning, setDeviceWarning] = useState<string | null>(null);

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

  if (!call) {
    throw new Error("useStreamCall must be used within StreamCall component");
  }

  return (
    <div className="flex min-h-[calc(100vh-7rem)] w-full flex-col items-center justify-center gap-4 px-4 text-white">
      <h1 className="text-2xl font-bold">Audio &amp; Video Setup</h1>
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
        disabled={isJoining}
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
