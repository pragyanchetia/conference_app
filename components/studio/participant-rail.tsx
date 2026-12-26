"use client";

import { useMemo } from "react";
import {
  ParticipantView,
  StreamVideoParticipant,
  useCallStateHooks,
} from "@stream-io/video-react-sdk";
import { Hand, Lock, Mic, MicOff, Target, Unlock } from "lucide-react";
import { cn } from "@/lib/utils";
import type { HandRaiseEntry } from "@/types/smart-board";

interface ParticipantRailProps {
  pointerHolderId: string | null;
  allowedMicUserIds: string[];
  openFloor: boolean;
  handRaiseQueue: HandRaiseEntry[];
  canManageFloor: boolean;
  localUserId: string;
  compactHorizontal?: boolean;
  twoColumnGrid?: boolean;
  onPassPointer: (userId: string, userName: string) => void;
  onToggleGuestMic: (userId: string, userName: string) => void;
  onToggleOpenFloor: () => void;
}

export default function ParticipantRail({
  pointerHolderId,
  allowedMicUserIds,
  openFloor,
  handRaiseQueue,
  canManageFloor,
  localUserId,
  compactHorizontal = false,
  twoColumnGrid = false,
  onPassPointer,
  onToggleGuestMic,
  onToggleOpenFloor,
}: ParticipantRailProps) {
  const { useParticipants } = useCallStateHooks();
  const participants = useParticipants();

  const handRaiseSet = useMemo(
    () => new Set(handRaiseQueue.map((h) => h.userId)),
    [handRaiseQueue]
  );

  // Deduplicate by sessionId and sort: 1) Pointer Holder, 2) Guest Mics, 3) Hand Raised, 4) Listeners
  const sortedParticipants = useMemo(() => {
    return [...participants].sort((a, b) => {
      const aHolder = a.userId === pointerHolderId;
      const bHolder = b.userId === pointerHolderId;
      if (aHolder !== bHolder) return aHolder ? -1 : 1;

      const aGuest = allowedMicUserIds.includes(a.userId);
      const bGuest = allowedMicUserIds.includes(b.userId);
      if (aGuest !== bGuest) return aGuest ? -1 : 1;

      const aHand = handRaiseSet.has(a.userId);
      const bHand = handRaiseSet.has(b.userId);
      if (aHand !== bHand) return aHand ? -1 : 1;

      return (a.name || a.userId).localeCompare(b.name || b.userId);
    });
  }, [allowedMicUserIds, handRaiseSet, participants, pointerHolderId]);

  return (
    <aside className="flex size-full min-h-0 flex-col gap-2 overflow-hidden rounded-2xl border border-white/10 bg-[#10141d] p-2.5">
      {/* Rail Header + Quick Open-Floor Switch */}
      <div className="flex shrink-0 items-center justify-between gap-2 px-1">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Stage Feed ({sortedParticipants.length})
        </span>
        {canManageFloor && (
          <button
            type="button"
            onClick={onToggleOpenFloor}
            className={cn(
              "inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition",
              openFloor
                ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
            )}
          >
            {openFloor ? (
              <>
                <Unlock size={11} />
                <span>Open Floor</span>
              </>
            ) : (
              <>
                <Lock size={11} />
                <span>Release Mics</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Scrollable Video Cards */}
      <div
        className={cn(
          "min-h-0 flex-1",
          compactHorizontal
            ? "flex gap-2 overflow-x-auto overflow-y-hidden pb-1"
            : twoColumnGrid
            ? "grid auto-rows-fr grid-cols-1 gap-2.5 overflow-y-auto sm:grid-cols-2"
            : "flex flex-col gap-2.5 overflow-y-auto pr-0.5"
        )}
      >
        {sortedParticipants.map((participant) => (
          <StudioParticipantCard
            key={participant.sessionId}
            participant={participant}
            isPointerHolder={participant.userId === pointerHolderId}
            isGuestMic={allowedMicUserIds.includes(participant.userId)}
            openFloor={openFloor}
            hasHandRaised={handRaiseSet.has(participant.userId)}
            isLocal={participant.userId === localUserId}
            canManageFloor={canManageFloor}
            compactHorizontal={compactHorizontal}
            fillHeight={twoColumnGrid}
            onPassPointer={onPassPointer}
            onToggleGuestMic={onToggleGuestMic}
          />
        ))}
      </div>
    </aside>
  );
}

export function StudioParticipantCard({
  participant,
  isPointerHolder,
  isGuestMic,
  openFloor,
  hasHandRaised,
  isLocal,
  canManageFloor,
  compactHorizontal = false,
  fillHeight = false,
  onPassPointer,
  onToggleGuestMic,
}: {
  participant: StreamVideoParticipant;
  isPointerHolder: boolean;
  isGuestMic: boolean;
  openFloor: boolean;
  hasHandRaised: boolean;
  isLocal: boolean;
  canManageFloor: boolean;
  compactHorizontal?: boolean;
  fillHeight?: boolean;
  onPassPointer: (userId: string, userName: string) => void;
  onToggleGuestMic: (userId: string, userName: string) => void;
}) {
  const displayName = participant.name || participant.userId || "Member";
  const canSpeak = isPointerHolder || isGuestMic || openFloor;
  const isSpeakingLive = Boolean(participant.isSpeaking && canSpeak);

  return (
    <div
      className={cn(
        "confo-studio-tile group relative overflow-hidden rounded-2xl bg-[#161b26] transition-all",
        compactHorizontal
          ? "h-full w-44 shrink-0"
          : fillHeight
          ? "min-h-[160px] w-full"
          : isPointerHolder
          ? "aspect-[16/10] w-full shrink-0"
          : "aspect-[16/9] w-full shrink-0",
        isPointerHolder
          ? "border-2 border-sky-400 shadow-[0_0_24px_-6px_rgba(56,189,248,0.45)]"
          : isSpeakingLive
          ? "border-2 border-emerald-400"
          : hasHandRaised
          ? "border border-amber-400/70"
          : "border border-white/10"
      )}
    >
      <ParticipantView participant={participant} muteAudio />

      {/* Top Role & Hand-Raise Badges */}
      <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex items-center justify-between gap-1">
        {isPointerHolder ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-sky-400 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-slate-950 shadow">
            <Target size={10} />
            Speaker
          </span>
        ) : isGuestMic ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/90 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-slate-950">
            <Mic size={10} />
            Guest Mic
          </span>
        ) : (
          <span />
        )}

        {hasHandRaised && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-slate-950 shadow">
            <Hand size={10} />
            Request
          </span>
        )}
      </div>

      {/* Bottom Nameplate & Mic Lock Status */}
      <div className="pointer-events-none absolute inset-x-2 bottom-2 z-10 flex items-center justify-between gap-1.5">
        <span className="inline-flex max-w-[78%] items-center gap-1.5 truncate rounded-full bg-black/70 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-md">
          <span className="truncate">
            {displayName}
            {isLocal ? " (You)" : ""}
          </span>
        </span>
        <span
          className={cn(
            "inline-flex size-6 items-center justify-center rounded-full backdrop-blur-md",
            canSpeak ? "bg-emerald-500/25 text-emerald-300" : "bg-black/70 text-rose-300"
          )}
        >
          {canSpeak ? <Mic size={12} /> : <MicOff size={12} />}
        </span>
      </div>

      {/* Direct Floor-Control Hover Overlay for Current Speaker / Host */}
      {canManageFloor && !isPointerHolder && (
        <div
          className={cn(
            "absolute inset-x-2 bottom-9 z-20 flex items-center justify-center gap-1.5 transition-opacity",
            hasHandRaised
              ? "opacity-100"
              : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
          )}
        >
          <button
            type="button"
            onClick={() => onPassPointer(participant.userId, displayName)}
            className="inline-flex items-center gap-1 rounded-xl bg-sky-400 px-2.5 py-1 text-[11px] font-bold text-slate-950 shadow-lg hover:bg-sky-300"
          >
            <Target size={11} />
            Pass Pointer
          </button>
          {!openFloor && (
            <button
              type="button"
              onClick={() => onToggleGuestMic(participant.userId, displayName)}
              className={cn(
                "inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-bold shadow-lg",
                isGuestMic
                  ? "bg-rose-500 text-white hover:bg-rose-400"
                  : "border border-white/20 bg-black/80 text-white hover:bg-black"
              )}
            >
              {isGuestMic ? "Mute" : "Allow Mic"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
