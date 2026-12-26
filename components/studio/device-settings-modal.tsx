"use client";

import { useCallback, useEffect, useState } from "react";
import { useCall, useCallStateHooks } from "@stream-io/video-react-sdk";
import { Check, Mic, RefreshCw, Video, Volume2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";

interface DeviceSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function DeviceSettingsModal({
  open,
  onOpenChange,
}: DeviceSettingsModalProps) {
  const call = useCall();
  const { useMicrophoneState, useCameraState, useSpeakerState } =
    useCallStateHooks();

  const {
    microphone,
    devices: streamMicDevices,
    selectedDevice: selectedMicId,
  } = useMicrophoneState();
  const {
    camera,
    devices: streamCamDevices,
    selectedDevice: selectedCamId,
  } = useCameraState();
  const {
    speaker,
    devices: streamSpeakerDevices,
    selectedDevice: selectedSpeakerId,
    isDeviceSelectionSupported: isSpeakerSupported,
  } = useSpeakerState();

  const [fallbackDevices, setFallbackDevices] = useState<MediaDeviceInfo[]>([]);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const enumerateBrowserDevices = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
      return;
    }
    setIsRefreshing(true);
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setFallbackDevices(list.filter((d) => Boolean(d.deviceId)));
    } catch {
      // Ignore restricted browser contexts
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void enumerateBrowserDevices();
    }
  }, [enumerateBrowserDevices, open]);

  const micList =
    streamMicDevices && streamMicDevices.length > 0
      ? streamMicDevices
      : fallbackDevices.filter((d) => d.kind === "audioinput");

  const camList =
    streamCamDevices && streamCamDevices.length > 0
      ? streamCamDevices
      : fallbackDevices.filter((d) => d.kind === "videoinput");

  const speakerList =
    streamSpeakerDevices && streamSpeakerDevices.length > 0
      ? streamSpeakerDevices
      : fallbackDevices.filter((d) => d.kind === "audiooutput");

  const handleSelectMic = async (deviceId: string, label: string) => {
    if (!call || !deviceId) return;
    setSwitchingId(`mic:${deviceId}`);
    try {
      await microphone.select(deviceId);
      toast({ description: `Microphone switched to ${label}` });
    } catch {
      toast({
        title: "Could not switch microphone",
        description: "Verify browser microphone permissions and try again.",
      });
    } finally {
      setSwitchingId(null);
    }
  };

  const handleSelectCam = async (deviceId: string, label: string) => {
    if (!call || !deviceId) return;
    setSwitchingId(`cam:${deviceId}`);
    try {
      await camera.select(deviceId);
      toast({ description: `Camera switched to ${label}` });
    } catch {
      toast({
        title: "Could not switch camera",
        description: "Verify camera permissions or check if another app is using it.",
      });
    } finally {
      setSwitchingId(null);
    }
  };

  const handleSelectSpeaker = async (deviceId: string, label: string) => {
    if (!deviceId) return;
    setSwitchingId(`spk:${deviceId}`);
    try {
      await speaker.select(deviceId);
      toast({ description: `Speaker output switched to ${label}` });
    } catch {
      toast({
        title: "Could not switch audio output",
        description: "Your browser may manage speaker output via OS sound settings.",
      });
    } finally {
      setSwitchingId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto border-white/10 bg-[#121620] text-white sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center justify-between pr-6">
            <DialogTitle className="text-base font-bold">
              Audio &amp; Video Devices
            </DialogTitle>
            <button
              type="button"
              onClick={() => void enumerateBrowserDevices()}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-semibold text-slate-300 transition hover:bg-white/10 hover:text-white"
            >
              <RefreshCw
                size={12}
                className={cn(isRefreshing && "animate-spin")}
              />
              Refresh
            </button>
          </div>
          <DialogDescription className="text-xs text-slate-400">
            Select your active microphone, camera, or speaker output immediately without leaving the call.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          {/* Microphones */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-400">
              <Mic size={13} />
              <span>Microphone ({micList.length})</span>
            </div>
            {micList.length > 0 ? (
              <div className="space-y-1">
                {micList.map((d, idx) => {
                  const label = d.label || `Microphone ${idx + 1}`;
                  const active = selectedMicId === d.deviceId;
                  const busy = switchingId === `mic:${d.deviceId}`;
                  return (
                    <button
                      key={`mic-${d.deviceId || idx}`}
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSelectMic(d.deviceId, label)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium transition",
                        active
                          ? "border-sky-400/60 bg-sky-400/15 text-white"
                          : "border-white/10 bg-[#181e2b] text-slate-300 hover:bg-[#1f2737] hover:text-white"
                      )}
                    >
                      <span className="truncate">{label}</span>
                      {active && <Check size={14} className="shrink-0 text-sky-400" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-xl border border-white/5 bg-[#181e2b] px-3 py-2 text-xs text-slate-400">
                No microphone detected or browser permission not granted yet.
              </p>
            )}
          </div>

          {/* Cameras */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-400">
              <Video size={13} />
              <span>Camera ({camList.length})</span>
            </div>
            {camList.length > 0 ? (
              <div className="space-y-1">
                {camList.map((d, idx) => {
                  const label = d.label || `Camera ${idx + 1}`;
                  const active = selectedCamId === d.deviceId;
                  const busy = switchingId === `cam:${d.deviceId}`;
                  return (
                    <button
                      key={`cam-${d.deviceId || idx}`}
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSelectCam(d.deviceId, label)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium transition",
                        active
                          ? "border-sky-400/60 bg-sky-400/15 text-white"
                          : "border-white/10 bg-[#181e2b] text-slate-300 hover:bg-[#1f2737] hover:text-white"
                      )}
                    >
                      <span className="truncate">{label}</span>
                      {active && <Check size={14} className="shrink-0 text-sky-400" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-xl border border-white/5 bg-[#181e2b] px-3 py-2 text-xs text-slate-400">
                No camera detected or browser permission not granted yet.
              </p>
            )}
          </div>

          {/* Speakers */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-400">
              <Volume2 size={13} />
              <span>Speaker / Headphones</span>
            </div>
            {isSpeakerSupported && speakerList.length > 0 ? (
              <div className="space-y-1">
                {speakerList.map((d, idx) => {
                  const label = d.label || `Speaker ${idx + 1}`;
                  const active = selectedSpeakerId === d.deviceId;
                  const busy = switchingId === `spk:${d.deviceId}`;
                  return (
                    <button
                      key={`spk-${d.deviceId || idx}`}
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSelectSpeaker(d.deviceId, label)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium transition",
                        active
                          ? "border-sky-400/60 bg-sky-400/15 text-white"
                          : "border-white/10 bg-[#181e2b] text-slate-300 hover:bg-[#1f2737] hover:text-white"
                      )}
                    >
                      <span className="truncate">{label}</span>
                      {active && <Check size={14} className="shrink-0 text-sky-400" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-xl border border-white/5 bg-[#181e2b] px-3 py-2 text-xs text-slate-400">
                Audio output device is managed by your operating system in this browser.
              </p>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
