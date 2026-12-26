"use client";

import { useMemo } from "react";
import { useCallStateHooks } from "@stream-io/video-react-sdk";
import { Presentation } from "lucide-react";
import { cn } from "@/lib/utils";
import { StudioParticipantCard } from "./participant-rail";
import type { HandRaiseEntry } from "@/types/smart-board";

interface CinemaGridProps {
  pointerHolderId: string | null;
  allowedMicUserIds: string[];
  openFloor: boolean;
  handRaiseQueue: HandRaiseEntry[];
  canManageFloor: boolean;
  localUserId: string;
  boardElementCount: number;
  onOpenBoardStudio: () => void;
  onPassPointer: (userId: string, userName: string) => void;
  onToggleGuestMic: (userId: string, userName: string) => void;
}

export default function CinemaGrid({
  pointerHolderId,
  allowedMicUserIds,
  openFloor,
  handRaiseQueue,
  canManageFloor,
  localUserId,
  boardElementCount,
  onOpenBoardStudio,
  onPassPointer,
  onToggleGuestMic,
}: CinemaGridProps) {
  const { useParticipants } = useCallStateHooks();
  const participants = useParticipants();

  const handRaiseSet = useMemo(
    () => new Set(handRaiseQueue.map((h) => h.userId)),
    [handRaiseQueue]
  );

  const sorted = useMemo(() => {
    return [...participants].sort((a, b) => {
      if ((a.userId === pointerHolderId) !== (b.userId === pointerHolderId)) {
        return a.userId === pointerHolderId ? -1 : 1;
      }
      return (a.name || a.userId).localeCompare(b.name || b.userId);
    });
  }, [participants, pointerHolderId]);

  const count = sorted.length;
  const gridColsClass =
    count <= 1
      ? "grid-cols-1 max-w-4xl mx-auto"
      : count === 2
      ? "grid-cols-1 md:grid-cols-2 max-w-6xl mx-auto"
      : count <= 4
      ? "grid-cols-1 sm:grid-cols-2 max-w-6xl mx-auto"
      : count <= 6
      ? "grid-cols-2 lg:grid-cols-3"
      : "grid-cols-2 md:grid-cols-3 xl:grid-cols-4";

  return (
    <div className="relative flex size-full min-h-0 flex-col gap-3">
      {/* Quick Floating Banner to Jump Back Into Smart Board */}
      <div className="flex shrink-0 items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#121722] px-3.5 py-2 text-xs">
        <span className="text-slate-300">
          Cinema Video View ·{" "}
          <span className="text-slate-400">
            Smart Board has {boardElementCount}{" "}
            {boardElementCount === 1 ? "item" : "items"} saved
          </span>
        </span>
        <button
          type="button"
          onClick={onOpenBoardStudio}
          className="inline-flex items-center gap-1.5 rounded-xl bg-sky-400/15 px-3 py-1 font-semibold text-sky-300 transition hover:bg-sky-400/25"
        >
          <Presentation size={13} />
          Open Smart Board
        </button>
      </div>

      <div className={cn("grid min-h-0 flex-1 w-full auto-rows-fr gap-3", gridColsClass)}>
        {sorted.map((participant) => (
          <StudioParticipantCard
            key={participant.sessionId}
            participant={participant}
            isPointerHolder={participant.userId === pointerHolderId}
            isGuestMic={allowedMicUserIds.includes(participant.userId)}
            openFloor={openFloor}
            hasHandRaised={handRaiseSet.has(participant.userId)}
            isLocal={participant.userId === localUserId}
            canManageFloor={canManageFloor}
            fillHeight
            onPassPointer={onPassPointer}
            onToggleGuestMic={onToggleGuestMic}
          />
        ))}
      </div>
    </div>
  );
}
