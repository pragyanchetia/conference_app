"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ParticipantView,
  ParticipantsAudio,
  StreamVideoParticipant,
  useCall,
  useCallStateHooks,
} from "@stream-io/video-react-sdk";
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, MonitorUp, Share2 } from "lucide-react";
import { cn } from "@/lib/utils";

const MOBILE_PAGE_SIZE = 6;

interface MobileCallGridProps {
  onShareLink?: () => void;
}

const MobileCallGrid = ({ onShareLink }: MobileCallGridProps) => {
  const call = useCall();
  const { useParticipants, useRemoteParticipants } = useCallStateHooks();
  const participants = useParticipants();
  const remoteParticipants = useRemoteParticipants();

  const [viewportEl, setViewportEl] = useState<HTMLDivElement | null>(null);
  const [page, setPage] = useState(0);
  const [pinnedSessionId, setPinnedSessionId] = useState<string | null>(null);

  // Register viewport with Stream SDK for adaptive video track quality
  useEffect(() => {
    if (!viewportEl || !call) return;
    const cleanup = call.setViewport(viewportEl);
    return () => cleanup();
  }, [viewportEl, call]);

  // Clear pin if that participant leaves
  useEffect(() => {
    if (!pinnedSessionId) return;
    const stillPresent = participants.some((p) => p.sessionId === pinnedSessionId);
    if (!stillPresent) setPinnedSessionId(null);
  }, [participants, pinnedSessionId]);

  const screenSharingParticipant = useMemo(
    () => participants.find((p) => Boolean(p.screenShareStream)) ?? null,
    [participants]
  );

  const pinnedParticipant = useMemo(
    () =>
      pinnedSessionId
        ? participants.find((p) => p.sessionId === pinnedSessionId) ?? null
        : null,
    [participants, pinnedSessionId]
  );

  const pageCount = Math.max(1, Math.ceil(participants.length / MOBILE_PAGE_SIZE));

  useEffect(() => {
    if (page > pageCount - 1) {
      setPage(Math.max(0, pageCount - 1));
    }
  }, [page, pageCount]);

  const visibleParticipants = useMemo(() => {
    const start = page * MOBILE_PAGE_SIZE;
    return participants.slice(start, start + MOBILE_PAGE_SIZE);
  }, [page, participants]);

  if (!call) return null;

  const hasSpotlight = Boolean(screenSharingParticipant || (pinnedParticipant && participants.length > 1));

  // Spotlight + Thumbnail Grid mode (when someone shares screen or user taps to focus a tile)
  if (hasSpotlight) {
    const isScreenShare = Boolean(screenSharingParticipant);
    const spotlightTarget = (screenSharingParticipant ?? pinnedParticipant)!;
    const stripParticipants = participants
      .filter((p) => isScreenShare || p.sessionId !== spotlightTarget.sessionId)
      .slice(0, 4);

    return (
      <div
        ref={setViewportEl}
        className="confo-mobile-grid flex size-full flex-col gap-2 overflow-hidden"
      >
        <ParticipantsAudio participants={remoteParticipants} />

        {/* Spotlight stage */}
        <div
          className={cn(
            "relative min-h-0 flex-[1.35] overflow-hidden rounded-2xl border border-sky-400/30 bg-[#15181d]",
            isScreenShare && "confo-mobile-grid--screenshare"
          )}
        >
          <ParticipantView
            participant={spotlightTarget}
            trackType={isScreenShare ? "screenShareTrack" : "videoTrack"}
            muteAudio
          />
          <div className="pointer-events-none absolute left-2.5 top-2.5 flex items-center gap-1.5 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-semibold text-sky-300 backdrop-blur-sm">
            {isScreenShare ? (
              <>
                <MonitorUp size={12} />
                <span>{spotlightTarget.name || "Member"}&apos;s screen</span>
              </>
            ) : (
              <span>Pinned</span>
            )}
          </div>
          {!isScreenShare && (
            <button
              type="button"
              onClick={() => setPinnedSessionId(null)}
              aria-label="Exit pinned view"
              className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm hover:bg-black/80"
            >
              <Minimize2 size={12} /> Grid
            </button>
          )}
        </div>

        {/* Compact 2-column participant grid below spotlight */}
        {stripParticipants.length > 0 && (
          <div
            className={cn(
              "grid min-h-0 flex-1 gap-2",
              stripParticipants.length === 1
                ? "grid-cols-1 grid-rows-1"
                : stripParticipants.length === 2
                ? "grid-cols-2 grid-rows-1"
                : "grid-cols-2 grid-rows-2"
            )}
          >
            {stripParticipants.map((participant) => (
              <MobileGridTile
                key={participant.sessionId}
                participant={participant}
                canPin={!isScreenShare && participants.length > 1}
                isPinned={pinnedSessionId === participant.sessionId}
                onTogglePin={() =>
                  setPinnedSessionId((curr) =>
                    curr === participant.sessionId ? null : participant.sessionId
                  )
                }
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  const count = visibleParticipants.length;

  // Dynamic CSS Grid classes tailored for portrait & mobile viewports:
  // 1 -> 1x1 full card
  // 2 -> 2x1 even vertical split (or 2-col on landscape phones)
  // 3 -> 2x2 bento grid (3rd spans 2 cols)
  // 4 -> 2x2 even grid
  // 5-6 -> 2x3 even grid
  const gridTemplateClass =
    count <= 1
      ? "grid-cols-1 grid-rows-1"
      : count === 2
      ? "grid-cols-1 grid-rows-2 landscape:grid-cols-2 landscape:grid-rows-1"
      : count <= 4
      ? "grid-cols-2 grid-rows-2"
      : "grid-cols-2 grid-rows-3";

  return (
    <div
      ref={setViewportEl}
      className="confo-mobile-grid flex size-full flex-col gap-2 overflow-hidden"
    >
      <ParticipantsAudio participants={remoteParticipants} />

      <div className={cn("grid min-h-0 flex-1 gap-2", gridTemplateClass)}>
        {visibleParticipants.map((participant, idx) => {
          // Make the odd last tile span full width so there is never an empty hole in the grid
          const spanFullRow =
            (count === 3 && idx === 2) || (count === 5 && idx === 4);

          return (
            <MobileGridTile
              key={participant.sessionId}
              participant={participant}
              className={spanFullRow ? "col-span-2" : undefined}
              canPin={participants.length > 1}
              isPinned={false}
              onTogglePin={() => setPinnedSessionId(participant.sessionId)}
            />
          );
        })}
      </div>

      {/* Solo waiting prompt */}
      {participants.length === 1 && onShareLink && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-dark-1/90 px-3.5 py-2 text-xs text-slate-300">
          <span className="truncate">You&apos;re the only one here right now</span>
          <button
            type="button"
            onClick={onShareLink}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sky-400/20 px-2.5 py-1 font-semibold text-sky-300 hover:bg-sky-400/30"
          >
            <Share2 size={12} /> Invite
          </button>
        </div>
      )}

      {/* Pagination pill for 7+ participants */}
      {pageCount > 1 && (
        <div className="mx-auto flex items-center gap-3 rounded-full border border-white/10 bg-dark-1/90 px-3 py-1 text-xs text-slate-300">
          <button
            type="button"
            disabled={page === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            aria-label="Previous participants page"
            className="rounded-full p-1 hover:bg-white/10 disabled:opacity-35"
          >
            <ChevronLeft size={15} />
          </button>
          <div className="flex items-center gap-1.5">
            {Array.from({ length: pageCount }).map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setPage(i)}
                aria-label={`Page ${i + 1}`}
                className={cn(
                  "h-1.5 rounded-full transition-all",
                  i === page ? "w-4 bg-sky-400" : "w-1.5 bg-white/30"
                )}
              />
            ))}
          </div>
          <button
            type="button"
            disabled={page >= pageCount - 1}
            onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
            aria-label="Next participants page"
            className="rounded-full p-1 hover:bg-white/10 disabled:opacity-35"
          >
            <ChevronRight size={15} />
          </button>
        </div>
      )}
    </div>
  );
};

const MobileGridTile = ({
  participant,
  className,
  canPin,
  isPinned,
  onTogglePin,
}: {
  participant: StreamVideoParticipant;
  className?: string;
  canPin: boolean;
  isPinned: boolean;
  onTogglePin: () => void;
}) => {
  return (
    <div
      className={cn(
        "group relative min-h-0 min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-[#15181d]",
        className
      )}
    >
      <ParticipantView participant={participant} muteAudio />
      {canPin && (
        <button
          type="button"
          onClick={onTogglePin}
          aria-label={isPinned ? "Unpin participant" : "Focus participant"}
          className="absolute right-2 top-2 z-10 inline-flex size-7 items-center justify-center rounded-full bg-black/55 text-white/85 backdrop-blur-sm transition hover:bg-black/80"
        >
          {isPinned ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
        </button>
      )}
    </div>
  );
};

export default MobileCallGrid;
