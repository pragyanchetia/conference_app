"use client";

import { useEffect, useState } from "react";
import { useCallStateHooks } from "@stream-io/video-react-sdk";
import {
  Check,
  ChevronDown,
  Columns,
  Copy,
  Hand,
  LayoutGrid,
  Lock,
  Mic,
  PanelRightClose,
  PanelRightOpen,
  Presentation,
  Share2,
  Target,
  Unlock,
  Users,
  Zap,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { HandRaiseEntry, StudioStageLayout } from "@/types/smart-board";

interface StudioHeaderProps {
  meetingTitle: string;
  meetingStartsAt?: string | null;
  participantCount: number;
  pointerHolderName: string;
  isLocalPointerHolder: boolean;
  openFloor: boolean;
  guestMicCount: number;
  handRaiseQueue: HandRaiseEntry[];
  canManageFloor: boolean;
  canOverrideAuthority: boolean;
  stageLayout: StudioStageLayout;
  onChangeStageLayout: (layout: StudioStageLayout) => void;
  showRightRail: boolean;
  onToggleRightRail: () => void;
  onShowParticipantsDrawer: () => void;
  onReclaimPointer: () => void;
  onPassPointer: (userId: string, userName: string) => void;
  onAllowGuestMic: (userId: string, userName: string) => void;
  onToggleOpenFloor: () => void;
  onToggleHandRaise: () => void;
  copied: boolean;
  onCopyLink: () => void;
  onShareLink: () => void;
}

function formatElapsed(ms: number) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

export default function StudioHeader({
  meetingTitle,
  meetingStartsAt,
  participantCount,
  pointerHolderName,
  isLocalPointerHolder,
  openFloor,
  guestMicCount,
  handRaiseQueue,
  canManageFloor,
  canOverrideAuthority,
  stageLayout,
  onChangeStageLayout,
  showRightRail,
  onToggleRightRail,
  onShowParticipantsDrawer,
  onReclaimPointer,
  onPassPointer,
  onAllowGuestMic,
  onToggleOpenFloor,
  onToggleHandRaise,
  copied,
  onCopyLink,
  onShareLink,
}: StudioHeaderProps) {
  const [elapsedLabel, setElapsedLabel] = useState("00:00");
  const { useParticipants, useLocalParticipant } = useCallStateHooks();
  const participants = useParticipants();
  const localParticipant = useLocalParticipant();
  const otherParticipants = participants.filter(
    (p) => p.userId && p.userId !== localParticipant?.userId
  );

  useEffect(() => {
    const origin = meetingStartsAt ? new Date(meetingStartsAt).getTime() : Date.now();
    const safeOrigin = Number.isFinite(origin) ? origin : Date.now();
    const tick = () => setElapsedLabel(formatElapsed(Date.now() - safeOrigin));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [meetingStartsAt]);

  return (
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0e1219]/95 px-3 py-2 backdrop-blur-md sm:px-5">
      {/* Left: Live Status, Title, Elapsed Timer & Board Recording Indicator */}
      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
        <span className="relative flex size-2.5 shrink-0">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex size-2.5 rounded-full bg-emerald-400" />
        </span>
        <h1 className="max-w-[140px] truncate text-xs font-bold text-white sm:max-w-[220px] sm:text-sm">
          {meetingTitle || "Live Studio"}
        </h1>
        <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[11px] text-slate-300 tabular-nums">
          {elapsedLabel}
        </span>
        <span
          title="Smart Board interactions are saved separately in Meeting History"
          className="hidden items-center gap-1 rounded-full border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold text-sky-300 xl:inline-flex"
        >
          <span className="size-1.5 rounded-full bg-sky-400" />
          Board Rec
        </span>
      </div>

      {/* Center: Interactive Active Pointer Authority Pill + Hand-Raise Queue + Host Reclaim */}
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        {canManageFloor ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition hover:brightness-110 sm:px-3",
                  isLocalPointerHolder
                    ? "border-sky-400/50 bg-sky-400/15 text-sky-200"
                    : "border-white/15 bg-[#151b26] text-slate-200"
                )}
              >
                <Target size={13} className="shrink-0 text-sky-400" />
                <span className="hidden text-[11px] text-slate-400 sm:inline">
                  Pointer:
                </span>
                <span className="max-w-[110px] truncate font-bold text-white sm:max-w-[150px]">
                  {isLocalPointerHolder
                    ? `${pointerHolderName} (You)`
                    : pointerHolderName}
                </span>
                <span
                  className={cn(
                    "hidden rounded-full px-2 py-0.5 text-[10px] font-semibold md:inline",
                    openFloor
                      ? "bg-emerald-500/20 text-emerald-300"
                      : guestMicCount > 0
                      ? "bg-amber-500/20 text-amber-200"
                      : "bg-white/10 text-slate-300"
                  )}
                >
                  {openFloor
                    ? "Open Floor"
                    : guestMicCount > 0
                    ? `+${guestMicCount} Guest Mic`
                    : "Strict Mic"}
                </span>
                <ChevronDown size={12} className="text-slate-400" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="center"
              className="w-64 border-white/10 bg-[#141923] text-white"
            >
              <DropdownMenuLabel className="text-xs text-slate-400">
                Pointer &amp; Floor Authority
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
              <DropdownMenuSeparator className="bg-white/10" />
              {otherParticipants.length > 0 ? (
                <>
                  <DropdownMenuLabel className="text-xs text-slate-400">
                    Pass Pointer or Allow Guest Mic
                  </DropdownMenuLabel>
                  {otherParticipants.map((p) => {
                    const pName = p.name || p.userId || "Participant";
                    return (
                      <div
                        key={p.sessionId}
                        className="flex items-center justify-between gap-2 px-2 py-1.5 text-xs"
                      >
                        <span className="truncate font-medium">{pName}</span>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onPassPointer(p.userId, pName)}
                            className="rounded-md bg-sky-400 px-2 py-0.5 text-[11px] font-bold text-slate-950 hover:bg-sky-300"
                          >
                            Pass
                          </button>
                          <button
                            type="button"
                            onClick={() => onAllowGuestMic(p.userId, pName)}
                            title="Toggle guest mic"
                            className="rounded-md border border-white/15 bg-white/5 p-1 text-emerald-300 hover:bg-white/10"
                          >
                            <Mic size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </>
              ) : (
                <div className="px-2 py-1.5 text-[11px] text-slate-400">
                  You hold the Pointer. When other members join, select them here to pass floor &amp; board control.
                </div>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <button
            type="button"
            onClick={onToggleHandRaise}
            title="Click to request the Pointer / microphone"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#151b26] px-2.5 py-1 text-xs text-slate-200 transition hover:border-amber-400/50 sm:px-3"
          >
            <Target size={13} className="shrink-0 text-sky-400" />
            <span className="hidden text-[11px] text-slate-400 sm:inline">
              Pointer:
            </span>
            <span className="max-w-[110px] truncate font-bold text-white sm:max-w-[150px]">
              {pointerHolderName}
            </span>
            <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
              Ask
            </span>
          </button>
        )}

        {/* Pending Hand-Raise Queue Popover */}
        {handRaiseQueue.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-200 transition hover:bg-amber-500/25"
              >
                <Hand size={12} />
                <span>{handRaiseQueue.length}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="center"
              className="w-64 border-white/10 bg-[#141923] text-white"
            >
              <DropdownMenuLabel className="text-xs text-slate-400">
                Pointer &amp; Mic Requests ({handRaiseQueue.length})
              </DropdownMenuLabel>
              <DropdownMenuSeparator className="bg-white/10" />
              {handRaiseQueue.map((req) => (
                <div
                  key={req.userId}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 text-xs"
                >
                  <span className="truncate font-semibold">{req.name}</span>
                  {canManageFloor ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onPassPointer(req.userId, req.name)}
                        className="rounded-md bg-sky-400 px-2 py-0.5 text-[11px] font-bold text-slate-950 hover:bg-sky-300"
                      >
                        Pass Pointer
                      </button>
                      <button
                        type="button"
                        onClick={() => onAllowGuestMic(req.userId, req.name)}
                        title="Allow temporary guest mic"
                        className="rounded-md border border-white/15 bg-white/5 p-1 text-emerald-300 hover:bg-white/10"
                      >
                        <Mic size={12} />
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-amber-300">Waiting</span>
                  )}
                </div>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        {/* Host / Admin Immediate Reclaim Override */}
        {canOverrideAuthority && !isLocalPointerHolder && (
          <button
            type="button"
            onClick={onReclaimPointer}
            title="Take back the Pointer and Smart Board immediately"
            className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-1 text-xs font-bold text-slate-950 shadow-sm transition hover:bg-amber-300"
          >
            <Zap size={12} />
            <span className="hidden sm:inline">Reclaim Pointer</span>
            <span className="sm:hidden">Reclaim</span>
          </button>
        )}
      </div>

      {/* Right: Stage Layout Switcher, Link Sharing & Rail Toggle */}
      <div className="flex items-center gap-1.5">
        {/* 3-Mode Stage Layout Switcher */}
        <div className="flex items-center rounded-xl border border-white/10 bg-[#151a24] p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => onChangeStageLayout("board")}
            title="Board Studio Layout"
            className={cn(
              "inline-flex items-center gap-1 rounded-lg px-2 py-1 transition",
              stageLayout === "board"
                ? "bg-sky-400 text-slate-950"
                : "text-slate-300 hover:text-white"
            )}
          >
            <Presentation size={13} />
            <span className="hidden lg:inline">Board</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeStageLayout("split")}
            title="50/50 Split Stage"
            className={cn(
              "hidden items-center gap-1 rounded-lg px-2 py-1 transition sm:inline-flex",
              stageLayout === "split"
                ? "bg-sky-400 text-slate-950"
                : "text-slate-300 hover:text-white"
            )}
          >
            <Columns size={13} />
            <span className="hidden lg:inline">Split</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeStageLayout("grid")}
            title="Cinema Video Grid"
            className={cn(
              "inline-flex items-center gap-1 rounded-lg px-2 py-1 transition",
              stageLayout === "grid"
                ? "bg-sky-400 text-slate-950"
                : "text-slate-300 hover:text-white"
            )}
          >
            <LayoutGrid size={13} />
            <span className="hidden lg:inline">Cinema</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onCopyLink}
          title="Copy invite link"
          className="hidden items-center gap-1 rounded-xl border border-white/10 bg-[#151a24] px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/10 sm:inline-flex"
        >
          {copied ? (
            <Check size={13} className="text-emerald-300" />
          ) : (
            <Copy size={13} />
          )}
        </button>

        <button
          type="button"
          onClick={onShareLink}
          title="Share invite link"
          className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-[#151a24] px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
        >
          <Share2 size={13} />
        </button>

        {/* Mobile Participants Drawer vs Desktop Video Rail Collapse */}
        <button
          type="button"
          onClick={onShowParticipantsDrawer}
          aria-label="Participants list"
          className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-[#151a24] px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10 md:hidden"
        >
          <Users size={13} className="text-sky-400" />
          <span>{participantCount}</span>
        </button>

        {stageLayout === "board" && (
          <button
            type="button"
            onClick={onToggleRightRail}
            title={showRightRail ? "Expand Smart Board full-width" : "Show video rail"}
            className="hidden items-center gap-1 rounded-xl border border-white/10 bg-[#151a24] px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/10 md:inline-flex"
          >
            {showRightRail ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
            <span>{participantCount}</span>
          </button>
        )}
      </div>
    </header>
  );
}
