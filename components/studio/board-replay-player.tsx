"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Target,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  BOARD_VIRTUAL_HEIGHT,
  BOARD_VIRTUAL_WIDTH,
  BoardImageElement,
  BoardNoteElement,
  BoardStrokeElement,
  BoardTimelineEventRecord,
  SmartBoardElement,
} from "@/types/smart-board";

interface BoardReplayPlayerProps {
  finalElements: SmartBoardElement[];
  events: BoardTimelineEventRecord[];
  defaultHostName?: string;
  meetingTitle?: string;
}

function formatMs(ms: number) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function computeTotalSlides(
  elements: SmartBoardElement[],
  events: BoardTimelineEventRecord[]
): number {
  let maxSlide = 0;
  for (const el of elements) {
    if (typeof el.slideIndex === "number" && el.slideIndex > maxSlide) {
      maxSlide = el.slideIndex;
    }
  }
  for (const ev of events) {
    const sIdx = ev.payload?.slideIndex;
    if (typeof sIdx === "number" && sIdx > maxSlide) {
      maxSlide = sIdx;
    }
    const tot = ev.payload?.totalSlides;
    if (typeof tot === "number" && tot - 1 > maxSlide) {
      maxSlide = tot - 1;
    }
  }
  return maxSlide + 1;
}

function reconstructBoardAtStep(
  events: BoardTimelineEventRecord[],
  stepCount: number,
  fallbackHost: string
): {
  elements: SmartBoardElement[];
  activeSlideIndex: number;
  pointerHolderName: string;
  lastEventLabel: string;
  currentOffsetMs: number;
} {
  const map = new Map<string, SmartBoardElement>();
  const order: string[] = [];
  let activeSlideIndex = 0;
  let pointerHolderName = fallbackHost;
  let lastEventLabel = "Meeting started";
  let currentOffsetMs = 0;

  const limit = Math.min(events.length, Math.max(0, stepCount));
  for (let i = 0; i < limit; i++) {
    const ev = events[i];
    currentOffsetMs = ev.offsetMs;
    const actor = ev.actorName || fallbackHost;

    switch (ev.eventType) {
      case "ELEMENT_ADD":
      case "SCREEN_FREEZE": {
        const el = ev.payload?.element as SmartBoardElement | undefined;
        if (el?.id) {
          if (typeof el.slideIndex === "number" && el.slideIndex >= 0) {
            activeSlideIndex = el.slideIndex;
          }
          if (!map.has(el.id)) order.push(el.id);
          map.set(el.id, el);
          lastEventLabel =
            ev.eventType === "SCREEN_FREEZE"
              ? `${actor} took a screen snap on Slide ${activeSlideIndex + 1}`
              : el.kind === "stroke"
              ? `${actor} drew on Slide ${activeSlideIndex + 1}`
              : el.kind === "image"
              ? `${actor} pasted an image on Slide ${activeSlideIndex + 1}`
              : `${actor} added a ${
                  el.kind === "sticky" ? "sticky note" : "text card"
                } on Slide ${activeSlideIndex + 1}`;
        }
        break;
      }
      case "ELEMENT_UPDATE": {
        const el = ev.payload?.element as SmartBoardElement | undefined;
        if (el?.id) {
          if (typeof el.slideIndex === "number" && el.slideIndex >= 0) {
            activeSlideIndex = el.slideIndex;
          }
          if (!map.has(el.id)) order.push(el.id);
          map.set(el.id, el);
          lastEventLabel = `${actor} updated an item on Slide ${
            activeSlideIndex + 1
          }`;
        }
        break;
      }
      case "ELEMENT_DELETE": {
        const id = String(ev.payload?.elementId || "");
        if (id) {
          map.delete(id);
          lastEventLabel = `${actor} removed an item`;
        }
        break;
      }
      case "BOARD_CLEAR": {
        const targetSlide =
          typeof ev.payload?.slideIndex === "number"
            ? ev.payload.slideIndex
            : null;
        if (targetSlide === null) {
          map.clear();
          order.length = 0;
          lastEventLabel = `${actor} cleared the board`;
        } else {
          activeSlideIndex = targetSlide;
          for (const [k, val] of Array.from(map.entries())) {
            if ((val.slideIndex ?? 0) === targetSlide) {
              map.delete(k);
            }
          }
          lastEventLabel = `${actor} cleared Slide ${targetSlide + 1}`;
        }
        break;
      }
      case "SLIDE_CHANGE": {
        const nextSlide =
          typeof ev.payload?.slideIndex === "number" && ev.payload.slideIndex >= 0
            ? ev.payload.slideIndex
            : 0;
        activeSlideIndex = nextSlide;
        lastEventLabel = ev.payload?.createdNew
          ? `${actor} created Slide ${nextSlide + 1}`
          : `${actor} switched to Slide ${nextSlide + 1}`;
        break;
      }
      case "POINTER_PASS": {
        const nextHolder = String(ev.payload?.pointerHolderName || actor);
        pointerHolderName = nextHolder;
        lastEventLabel = `Pointer passed to ${nextHolder}`;
        break;
      }
      default:
        break;
    }
  }

  const elements: SmartBoardElement[] = [];
  for (const id of order) {
    const item = map.get(id);
    if (item) elements.push(item);
  }

  return {
    elements,
    activeSlideIndex,
    pointerHolderName,
    lastEventLabel,
    currentOffsetMs,
  };
}

export default function BoardReplayPlayer({
  finalElements,
  events,
  defaultHostName = "Host",
  meetingTitle = "Meeting",
}: BoardReplayPlayerProps) {
  const hasTimeline = events.length > 0;
  const [viewMode, setViewMode] = useState<"replay" | "final">(
    hasTimeline ? "replay" : "final"
  );
  const [stepIndex, setStepIndex] = useState<number>(events.length);
  const [manualSlideOverride, setManualSlideOverride] = useState<number | null>(
    null
  );
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setStepIndex(events.length);
    setViewMode(events.length > 0 ? "replay" : "final");
    setManualSlideOverride(null);
  }, [events.length]);

  useEffect(() => {
    const onFs = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen((prev) => (prev ? false : prev));
      }
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const totalSlides = useMemo(
    () => computeTotalSlides(finalElements, events),
    [events, finalElements]
  );

  const totalDurationMs = useMemo(
    () => (events.length > 0 ? events[events.length - 1].offsetMs : 0),
    [events]
  );

  const replayFrame = useMemo(
    () => reconstructBoardAtStep(events, stepIndex, defaultHostName),
    [defaultHostName, events, stepIndex]
  );

  const activeSlideIndex =
    manualSlideOverride !== null
      ? Math.min(totalSlides - 1, Math.max(0, manualSlideOverride))
      : viewMode === "replay" && hasTimeline
      ? replayFrame.activeSlideIndex
      : 0;

  const sourceElements =
    viewMode === "final" || !hasTimeline ? finalElements : replayFrame.elements;

  const slideElements = useMemo(
    () =>
      sourceElements.filter(
        (el) => (el.slideIndex ?? 0) === activeSlideIndex
      ),
    [activeSlideIndex, sourceElements]
  );

  const strokes = useMemo(
    () =>
      slideElements.filter(
        (el): el is BoardStrokeElement => el.kind === "stroke"
      ),
    [slideElements]
  );

  const cards = useMemo(
    () =>
      slideElements.filter(
        (el): el is BoardNoteElement | BoardImageElement => el.kind !== "stroke"
      ),
    [slideElements]
  );

  // Follow recorded slide transitions automatically while playing
  useEffect(() => {
    if (!isPlaying || !hasTimeline) return;
    setManualSlideOverride(null);
    const intervalMs = Math.max(110, Math.round(480 / speed));
    const id = window.setInterval(() => {
      setStepIndex((prev) => {
        if (prev >= events.length) {
          setIsPlaying(false);
          return events.length;
        }
        return prev + 1;
      });
    }, intervalMs);

    return () => window.clearInterval(id);
  }, [events.length, hasTimeline, isPlaying, speed]);

  // Paint strokes for active slide
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, BOARD_VIRTUAL_WIDTH, BOARD_VIRTUAL_HEIGHT);
    for (const s of strokes) {
      if (s.points.length === 0) continue;
      ctx.save();
      ctx.globalAlpha = s.strokeStyle === "highlighter" ? 0.36 : 1;
      ctx.strokeStyle = s.color;
      ctx.fillStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (s.points.length === 1) {
        ctx.beginPath();
        ctx.arc(s.points[0].x, s.points[0].y, s.width * 0.65, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(s.points[0].x, s.points[0].y);
        for (let i = 1; i < s.points.length; i++) {
          ctx.lineTo(s.points[i].x, s.points[i].y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  }, [strokes]);

  const handleTogglePlay = () => {
    if (!hasTimeline) return;
    setViewMode("replay");
    setManualSlideOverride(null);
    if (stepIndex >= events.length) {
      setStepIndex(0);
      setIsPlaying(true);
    } else {
      setIsPlaying((p) => !p);
    }
  };

  const handleToggleFullscreen = async () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
        }
      } catch {
        // Fallback CSS fullscreen already active
      }
    } else {
      setIsFullscreen(false);
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        }
      } catch {
        // Ignore
      }
    }
  };

  const handleDownloadSnapshot = useCallback(async () => {
    const out = document.createElement("canvas");
    out.width = BOARD_VIRTUAL_WIDTH;
    out.height = BOARD_VIRTUAL_HEIGHT;
    const ctx = out.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#0b0e14";
    ctx.fillRect(0, 0, out.width, out.height);

    for (const item of cards) {
      if ("dataUrl" in item) {
        await new Promise<void>((resolve) => {
          const im = new window.Image();
          im.onload = () => {
            ctx.drawImage(im, item.x, item.y, item.width, item.height);
            resolve();
          };
          im.onerror = () => resolve();
          im.src = item.dataUrl;
        });
      } else {
        ctx.fillStyle = item.kind === "sticky" ? item.color : "#171c26";
        ctx.fillRect(item.x, item.y, item.width, item.height);
        ctx.fillStyle = item.kind === "sticky" ? "#0f172a" : "#f8fafc";
        ctx.font = "600 18px sans-serif";
        item.text
          .split("\n")
          .slice(0, 8)
          .forEach((line, idx) => {
            ctx.fillText(line.slice(0, 46), item.x + 16, item.y + 34 + idx * 24);
          });
      }
    }

    if (canvasRef.current) {
      ctx.drawImage(canvasRef.current, 0, 0);
    }

    const a = document.createElement("a");
    const slug = meetingTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
    a.download = `${slug || "meeting"}-slide-${activeSlideIndex + 1}.png`;
    a.href = out.toDataURL("image/png");
    a.click();
  }, [activeSlideIndex, cards, meetingTitle]);

  return (
    <div
      className={cn(
        "flex flex-col gap-3 bg-[#0d1118]",
        isFullscreen
          ? "fixed inset-0 z-[90] h-[100dvh] w-screen p-4"
          : "rounded-2xl border border-white/10 p-3.5 sm:p-4"
      )}
    >
      {/* Top Bar: Pointer Badge, Multi-Slide Switcher, Replay/Final Toggle, Export & Full Screen */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-400/10 px-2.5 py-1 font-semibold text-sky-300">
            <Target size={12} />
            Pointer:{" "}
            {viewMode === "replay"
              ? replayFrame.pointerHolderName
              : defaultHostName}
          </span>
          {viewMode === "replay" && hasTimeline && (
            <span className="truncate text-slate-400">
              {replayFrame.lastEventLabel}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Slide Browser */}
          <div className="flex items-center gap-0.5 rounded-xl border border-white/10 bg-[#151b26] p-0.5">
            <button
              type="button"
              disabled={activeSlideIndex <= 0}
              onClick={() => {
                setIsPlaying(false);
                setManualSlideOverride(Math.max(0, activeSlideIndex - 1));
              }}
              title="Previous slide"
              className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-35"
            >
              <ChevronLeft size={13} />
            </button>
            <span className="px-2 font-mono text-[11px] font-bold text-white tabular-nums">
              Slide {activeSlideIndex + 1} / {totalSlides}
            </span>
            <button
              type="button"
              disabled={activeSlideIndex >= totalSlides - 1}
              onClick={() => {
                setIsPlaying(false);
                setManualSlideOverride(
                  Math.min(totalSlides - 1, activeSlideIndex + 1)
                );
              }}
              title="Next slide"
              className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-35"
            >
              <ChevronRight size={13} />
            </button>
          </div>

          {hasTimeline && (
            <div className="flex items-center rounded-xl border border-white/10 bg-[#151b26] p-0.5 font-semibold">
              <button
                type="button"
                onClick={() => {
                  setManualSlideOverride(null);
                  setViewMode("replay");
                }}
                className={cn(
                  "rounded-lg px-2.5 py-1 transition",
                  viewMode === "replay"
                    ? "bg-sky-400 text-slate-950"
                    : "text-slate-300 hover:text-white"
                )}
              >
                Timeline Replay ({events.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setManualSlideOverride(0);
                  setViewMode("final");
                }}
                className={cn(
                  "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 transition",
                  viewMode === "final"
                    ? "bg-sky-400 text-slate-950"
                    : "text-slate-300 hover:text-white"
                )}
              >
                <Layers size={12} />
                Final Slides
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleDownloadSnapshot()}
            className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-[#151b26] px-2.5 py-1.5 font-semibold text-slate-200 transition hover:bg-white/10"
          >
            <Download size={13} />
            <span>PNG</span>
          </button>

          <button
            type="button"
            onClick={() => void handleToggleFullscreen()}
            className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-[#151b26] px-2.5 py-1.5 font-semibold text-slate-200 transition hover:bg-white/10"
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            <span className="hidden sm:inline">
              {isFullscreen ? "Exit Full" : "Full Screen"}
            </span>
          </button>
        </div>
      </div>

      {/* Fixed Non-Scrolling Board Replay Surface */}
      <div
        className={cn(
          "relative w-full overflow-hidden rounded-xl border border-white/10 bg-[#0a0e14]",
          isFullscreen ? "min-h-0 flex-1" : "aspect-[16/10]"
        )}
        style={{
          backgroundImage:
            "radial-gradient(rgba(148, 163, 184, 0.13) 1px, transparent 1px)",
          backgroundSize: "22px 22px",
        }}
      >
        <div className="absolute inset-0 overflow-hidden">
          {cards.map((item) => {
            const stylePos = {
              left: `${(item.x / BOARD_VIRTUAL_WIDTH) * 100}%`,
              top: `${(item.y / BOARD_VIRTUAL_HEIGHT) * 100}%`,
              width: `${(item.width / BOARD_VIRTUAL_WIDTH) * 100}%`,
              height: `${(item.height / BOARD_VIRTUAL_HEIGHT) * 100}%`,
            };

            if ("dataUrl" in item) {
              return (
                <div
                  key={item.id}
                  style={stylePos}
                  className={cn(
                    "absolute z-10 flex flex-col overflow-hidden rounded-xl border bg-[#121720] shadow-lg",
                    item.kind === "frozen-screen"
                      ? "border-emerald-400/45"
                      : "border-white/15"
                  )}
                >
                  <div className="shrink-0 truncate bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-slate-200">
                    {item.kind === "frozen-screen" ? "📸 " : "🖼 "}
                    {item.caption || item.authorName}
                  </div>
                  <div className="relative min-h-0 flex-1 bg-[#080b10]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.dataUrl}
                      alt={item.caption || "Board item"}
                      className="size-full object-contain"
                    />
                  </div>
                </div>
              );
            }

            const isSticky = item.kind === "sticky";
            return (
              <div
                key={item.id}
                style={{
                  ...stylePos,
                  backgroundColor: isSticky
                    ? item.color
                    : "rgba(21, 26, 36, 0.94)",
                }}
                className={cn(
                  "absolute z-10 flex flex-col overflow-hidden rounded-xl border p-2.5 shadow-lg",
                  isSticky
                    ? "border-black/15 text-slate-900"
                    : "border-sky-400/30 text-white"
                )}
              >
                <span className="mb-1 shrink-0 truncate text-[10px] font-bold opacity-75">
                  {item.authorName}
                </span>
                <p className="min-h-0 flex-1 overflow-hidden whitespace-pre-wrap break-words text-xs font-medium leading-relaxed">
                  {item.text}
                </p>
              </div>
            );
          })}
        </div>

        <canvas
          ref={canvasRef}
          width={BOARD_VIRTUAL_WIDTH}
          height={BOARD_VIRTUAL_HEIGHT}
          className="pointer-events-none absolute inset-0 z-20 size-full"
        />
      </div>

      {/* Interactive Timeline Transport Controls */}
      {hasTimeline && viewMode === "replay" && (
        <div className="flex shrink-0 flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-[#131823] px-3 py-2 text-xs">
          <button
            type="button"
            onClick={handleTogglePlay}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-400 px-3 py-1.5 font-bold text-slate-950 transition hover:bg-sky-300"
          >
            {isPlaying ? <Pause size={13} /> : <Play size={13} />}
            <span>
              {isPlaying
                ? "Pause"
                : stepIndex >= events.length
                ? "Replay"
                : "Play"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setManualSlideOverride(null);
              setStepIndex(0);
            }}
            title="Restart from beginning"
            className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <RotateCcw size={13} />
          </button>

          <input
            type="range"
            min={0}
            max={events.length}
            value={stepIndex}
            onChange={(e) => {
              setIsPlaying(false);
              setManualSlideOverride(null);
              setStepIndex(Number(e.target.value));
            }}
            aria-label="Scrub Smart Board recording timeline"
            className="min-w-[120px] flex-1 accent-sky-400"
          />

          <span className="font-mono text-[11px] text-slate-300 tabular-nums">
            {formatMs(replayFrame.currentOffsetMs)} / {formatMs(totalDurationMs)}{" "}
            · {stepIndex}/{events.length} steps
          </span>

          <div className="flex items-center rounded-lg border border-white/10 bg-[#0d1118] p-0.5 font-mono text-[11px]">
            {([1, 2, 4] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSpeed(s)}
                className={cn(
                  "rounded-md px-1.5 py-0.5 transition",
                  speed === s
                    ? "bg-sky-400 font-bold text-slate-950"
                    : "text-slate-400 hover:text-white"
                )}
              >
                {s}x
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
