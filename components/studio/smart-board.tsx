"use client";

import {
  ClipboardEvent as ReactClipboardEvent,
  PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ParticipantView,
  StreamVideoParticipant,
  useCall,
  useCallStateHooks,
} from "@stream-io/video-react-sdk";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  GripHorizontal,
  Highlighter,
  ImagePlus,
  Lock,
  Maximize2,
  Minimize2,
  MonitorStop,
  MonitorUp,
  MousePointer,
  PenTool,
  Plus,
  Radio,
  RotateCcw,
  StickyNote,
  Trash2,
  Type,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "@/components/ui/use-toast";
import {
  BOARD_VIRTUAL_HEIGHT,
  BOARD_VIRTUAL_WIDTH,
  BoardImageElement,
  BoardNoteElement,
  BoardPoint,
  BoardStrokeElement,
  DEFAULT_LIVE_SCREEN_PLACEMENT,
  LaserTrailPayload,
  LiveScreenCardPlacement,
  SmartBoardElement,
  SmartBoardTool,
} from "@/types/smart-board";

interface SmartBoardProps {
  elements: SmartBoardElement[];
  currentSlideIndex: number;
  totalSlides: number;
  remoteLasers: LaserTrailPayload[];
  canEditBoard: boolean;
  pointerHolderName: string;
  localUserId: string;
  localUserName: string;
  isSaving?: boolean;
  liveScreenPlacement?: LiveScreenCardPlacement;
  onUpdateLiveScreenPlacement?: (placement: LiveScreenCardPlacement) => void;
  onGoToSlide: (slideIndex: number) => void;
  onAddNewSlide: () => void;
  onAddElement: (
    el: SmartBoardElement,
    eventType?: "ELEMENT_ADD" | "SCREEN_FREEZE"
  ) => Promise<void> | void;
  onUpdateElement: (
    el: SmartBoardElement,
    commitToTimeline?: boolean
  ) => Promise<void> | void;
  onDeleteElement: (id: string) => void;
  onUndo: () => void;
  onClearBoard: () => void;
  onBroadcastLaser: (
    strokeId: string,
    cursor: BoardPoint,
    points: BoardPoint[],
    color?: string
  ) => void;
}

const COLOR_PALETTE = [
  { label: "Sky", value: "#38bdf8" },
  { label: "Emerald", value: "#34d399" },
  { label: "Amber", value: "#fbbf24" },
  { label: "Rose", value: "#fb7185" },
  { label: "Violet", value: "#a78bfa" },
  { label: "White", value: "#f8fafc" },
];

const STICKY_COLORS = ["#fef08a", "#bae6fd", "#bbf7d0", "#fecdd3", "#ddd6fe"];

const MIN_CARD_WIDTH = 180;
const MIN_CARD_HEIGHT = 110;
const MIN_SCREEN_WIDTH = 300;
const MIN_SCREEN_HEIGHT = 190;
const SAFE_PADDING = 14;

function clampPlacement(
  x: number,
  y: number,
  width: number,
  height: number,
  minW = MIN_CARD_WIDTH,
  minH = MIN_CARD_HEIGHT
) {
  const safeW = Math.max(
    minW,
    Math.min(BOARD_VIRTUAL_WIDTH - SAFE_PADDING * 2, Math.round(width))
  );
  const safeH = Math.max(
    minH,
    Math.min(BOARD_VIRTUAL_HEIGHT - SAFE_PADDING * 2, Math.round(height))
  );
  const safeX = Math.max(
    SAFE_PADDING,
    Math.min(BOARD_VIRTUAL_WIDTH - safeW - SAFE_PADDING, Math.round(x))
  );
  const safeY = Math.max(
    SAFE_PADDING,
    Math.min(BOARD_VIRTUAL_HEIGHT - safeH - SAFE_PADDING, Math.round(y))
  );
  return { x: safeX, y: safeY, width: safeW, height: safeH };
}

async function compressImageFileToDataUrl(
  file: Blob,
  maxDimension = 1100,
  quality = 0.82
): Promise<{ dataUrl: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image"));
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => reject(new Error("Invalid image format"));
      img.onload = () => {
        const scale = Math.min(
          1,
          maxDimension / Math.max(img.width, img.height, 1)
        );
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));
        const offscreen = document.createElement("canvas");
        offscreen.width = targetW;
        offscreen.height = targetH;
        const ctx = offscreen.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable"));
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const dataUrl = offscreen.toDataURL("image/webp", quality);
        resolve({ dataUrl, width: targetW, height: targetH });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Renders crystal-clear live screen video directly inside the Smart Board frame
 * WITHOUT Stream's blurred "You are presenting your screen" overlay.
 */
function LiveScreenFeed({
  participant,
  localScreenStream,
  onVideoElement,
}: {
  participant: StreamVideoParticipant;
  localScreenStream?: MediaStream;
  onVideoElement: (el: HTMLVideoElement | null) => void;
}) {
  const directVideoRef = useRef<HTMLVideoElement | null>(null);
  const directStream =
    (participant.isLocalParticipant ? localScreenStream : undefined) ||
    participant.screenShareStream ||
    undefined;

  useEffect(() => {
    const videoEl = directVideoRef.current;
    if (!videoEl || !directStream) return;
    if (videoEl.srcObject !== directStream) {
      videoEl.srcObject = directStream;
    }
    void videoEl.play().catch(() => undefined);
    onVideoElement(videoEl);
    return () => {
      onVideoElement(null);
    };
  }, [directStream, onVideoElement]);

  if (directStream) {
    return (
      <video
        ref={directVideoRef}
        autoPlay
        playsInline
        muted
        className="size-full bg-[#06080c] object-contain"
      />
    );
  }

  return (
    <div className="confo-board-screenshare size-full">
      <ParticipantView
        participant={participant}
        trackType="screenShareTrack"
        ParticipantViewUI={null}
        VideoPlaceholder={null}
        muteAudio
        refs={{
          setVideoElement: onVideoElement,
        }}
      />
    </div>
  );
}

export default function SmartBoard({
  elements,
  currentSlideIndex,
  totalSlides,
  remoteLasers,
  canEditBoard,
  pointerHolderName,
  localUserId,
  localUserName,
  isSaving = false,
  liveScreenPlacement,
  onUpdateLiveScreenPlacement,
  onGoToSlide,
  onAddNewSlide,
  onAddElement,
  onUpdateElement,
  onDeleteElement,
  onUndo,
  onClearBoard,
  onBroadcastLaser,
}: SmartBoardProps) {
  const call = useCall();
  const { useParticipants, useScreenShareState } = useCallStateHooks();
  const participants = useParticipants();
  const { isMute: isScreenShareOff, mediaStream: localScreenStream } =
    useScreenShareState();
  const isLocalScreenSharing = !isScreenShareOff;

  const [activeTool, setActiveTool] = useState<SmartBoardTool>("pen");
  const [strokeColor, setStrokeColor] = useState<string>("#38bdf8");
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const slideSurfaceRef = useRef<HTMLDivElement | null>(null);
  const strokeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const liveVideoElRef = useRef<HTMLVideoElement | null>(null);

  // Sync browser Esc fullscreen exit with component fullscreen state
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen((prev) => (prev ? false : prev));
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
        }
      } catch {
        // Fixed viewport CSS fullscreen (`fixed inset-0 z-[80]`) is already active as fallback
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
  }, [isFullscreen]);

  const screenSharingParticipant: StreamVideoParticipant | null = useMemo(
    () =>
      participants.find(
        (p) =>
          Boolean(p.screenShareStream) ||
          (p.isLocalParticipant && isLocalScreenSharing)
      ) ?? null,
    [isLocalScreenSharing, participants]
  );

  // Filter elements strictly for the active slide
  const slideElements = useMemo(
    () =>
      elements.filter(
        (el) => (el.slideIndex ?? 0) === currentSlideIndex
      ),
    [currentSlideIndex, elements]
  );

  const slideStrokes = useMemo(
    () =>
      slideElements.filter(
        (el): el is BoardStrokeElement => el.kind === "stroke"
      ),
    [slideElements]
  );

  const slideCards = useMemo(
    () =>
      slideElements.filter(
        (el): el is BoardNoteElement | BoardImageElement => el.kind !== "stroke"
      ),
    [slideElements]
  );

  const slideRemoteLasers = useMemo(
    () =>
      remoteLasers.filter(
        (l) => (l.slideIndex ?? 0) === currentSlideIndex
      ),
    [currentSlideIndex, remoteLasers]
  );

  // Keep synchronous refs for race-free, flicker-free canvas painting (#6)
  const slideStrokesRef = useRef<BoardStrokeElement[]>(slideStrokes);
  const remoteLasersRef = useRef<LaserTrailPayload[]>(slideRemoteLasers);
  const strokeColorRef = useRef<string>(strokeColor);

  const activeStrokeRef = useRef<{
    id: string;
    tool: "pen" | "highlighter";
    color: string;
    width: number;
    points: BoardPoint[];
  } | null>(null);

  const localLaserRef = useRef<{
    id: string;
    cursor: BoardPoint | null;
    points: BoardPoint[];
    clearTimer: number | null;
  }>({
    id: "local-laser",
    cursor: null,
    points: [],
    clearTimer: null,
  });

  useEffect(() => {
    strokeColorRef.current = strokeColor;
  }, [strokeColor]);

  const paintCanvasFromRefs = useCallback(() => {
    const canvas = strokeCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, BOARD_VIRTUAL_WIDTH, BOARD_VIRTUAL_HEIGHT);

    const drawPath = (
      pts: BoardPoint[],
      color: string,
      width: number,
      alpha = 1,
      glow = false
    ) => {
      if (pts.length === 0) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (glow) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 16;
      }
      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, width * 0.65, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawLaserHead = (pt: BoardPoint, color: string, label?: string) => {
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 20;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 9, 0, Math.PI * 2);
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
      ctx.fill();

      if (label) {
        ctx.font = "700 16px sans-serif";
        ctx.fillStyle = color;
        ctx.fillText(label, pt.x + 14, pt.y + 5);
      }
      ctx.restore();
    };

    // 1. Committed slide strokes
    for (const s of slideStrokesRef.current) {
      drawPath(
        s.points,
        s.color,
        s.width,
        s.strokeStyle === "highlighter" ? 0.36 : 1,
        false
      );
    }

    // 2. Active local in-progress stroke
    const active = activeStrokeRef.current;
    if (active) {
      drawPath(
        active.points,
        active.color,
        active.width,
        active.tool === "highlighter" ? 0.36 : 1,
        false
      );
    }

    // 3. Local live laser pointer + comet trail
    const localLaser = localLaserRef.current;
    if (localLaser.points.length > 1) {
      drawPath(localLaser.points, "#f43f5e", 5, 0.85, true);
    }
    if (localLaser.cursor) {
      drawLaserHead(localLaser.cursor, "#f43f5e");
    }

    // 4. Remote live laser pointers
    for (const remote of remoteLasersRef.current) {
      if (remote.points?.length > 1) {
        drawPath(remote.points, remote.color || "#f43f5e", 5, 0.85, true);
      }
      if (remote.cursor) {
        drawLaserHead(
          remote.cursor,
          remote.color || "#f43f5e",
          remote.authorName
        );
      }
    }
  }, []);

  // Keep refs synced with props and repaint immediately without ever losing optimistic strokes
  useEffect(() => {
    slideStrokesRef.current = slideStrokes;
    paintCanvasFromRefs();
  }, [paintCanvasFromRefs, slideStrokes]);

  useEffect(() => {
    remoteLasersRef.current = slideRemoteLasers;
    paintCanvasFromRefs();
  }, [paintCanvasFromRefs, slideRemoteLasers]);

  // Live Screen-in-Board placement & drag/resize state
  const [localScreenPlacement, setLocalScreenPlacement] =
    useState<LiveScreenCardPlacement>(() =>
      clampPlacement(
        (liveScreenPlacement ?? DEFAULT_LIVE_SCREEN_PLACEMENT).x,
        (liveScreenPlacement ?? DEFAULT_LIVE_SCREEN_PLACEMENT).y,
        (liveScreenPlacement ?? DEFAULT_LIVE_SCREEN_PLACEMENT).width,
        (liveScreenPlacement ?? DEFAULT_LIVE_SCREEN_PLACEMENT).height,
        MIN_SCREEN_WIDTH,
        MIN_SCREEN_HEIGHT
      )
    );

  useEffect(() => {
    if (liveScreenPlacement) {
      setLocalScreenPlacement(
        clampPlacement(
          liveScreenPlacement.x,
          liveScreenPlacement.y,
          liveScreenPlacement.width,
          liveScreenPlacement.height,
          MIN_SCREEN_WIDTH,
          MIN_SCREEN_HEIGHT
        )
      );
    }
  }, [liveScreenPlacement]);

  const interactionRef = useRef<{
    mode: "move" | "resize";
    targetKind: "element" | "live-screen";
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  // Explicit Take Snap ONLY — never auto-pastes a black screen when screen sharing ends (#9)
  const handleToggleScreenInBoard = useCallback(async () => {
    if (!call || !canEditBoard) return;
    try {
      if (isLocalScreenSharing) {
        await call.screenShare.disable();
      } else {
        await call.screenShare.enable();
      }
    } catch {
      toast({
        title: "Screen share cancelled",
        description:
          "Allow browser screen-capture permission to display your screen inside the Smart Board.",
      });
    }
  }, [call, canEditBoard, isLocalScreenSharing]);

  const handleTakeScreenSnap = useCallback(async () => {
    if (!canEditBoard) return;
    const videoEl = liveVideoElRef.current;
    if (
      !videoEl ||
      videoEl.readyState < 2 ||
      videoEl.videoWidth <= 0 ||
      videoEl.videoHeight <= 0
    ) {
      toast({
        title: "Screen video still loading",
        description: "Wait a moment for the live screen feed to appear before taking a snap.",
      });
      return;
    }

    const maxW = 1150;
    const scale = Math.min(1, maxW / videoEl.videoWidth);
    const w = Math.max(1, Math.round(videoEl.videoWidth * scale));
    const h = Math.max(1, Math.round(videoEl.videoHeight * scale));
    const offscreen = document.createElement("canvas");
    offscreen.width = w;
    offscreen.height = h;
    const ctx = offscreen.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(videoEl, 0, 0, w, h);

    // Guard against completely blank/uninitialized black frames
    const sample = ctx.getImageData(
      Math.floor(w * 0.25),
      Math.floor(h * 0.25),
      Math.min(32, Math.max(1, Math.floor(w * 0.5))),
      Math.min(32, Math.max(1, Math.floor(h * 0.5)))
    ).data;
    let nonZeroChannels = 0;
    for (let i = 0; i < sample.length; i += 4) {
      if (sample[i] > 3 || sample[i + 1] > 3 || sample[i + 2] > 3) {
        nonZeroChannels++;
        break;
      }
    }
    if (nonZeroChannels === 0) {
      toast({
        title: "Blank screen frame detected",
        description: "Switch to an active window and click Take Snap again.",
      });
      return;
    }

    const dataUrl = offscreen.toDataURL("image/webp", 0.84);
    const aspect = w / h;
    const targetW = Math.min(640, localScreenPlacement.width);
    const targetH = Math.round(targetW / Math.max(aspect, 0.45));
    const safeBox = clampPlacement(
      localScreenPlacement.x + 28,
      localScreenPlacement.y + 28,
      targetW,
      targetH
    );

    const snapCard: BoardImageElement = {
      id: crypto.randomUUID(),
      kind: "frozen-screen",
      slideIndex: currentSlideIndex,
      ...safeBox,
      dataUrl,
      caption: `Screen Snap · ${
        screenSharingParticipant?.name || localUserName
      }`,
      authorId: localUserId,
      authorName: localUserName,
      createdAt: Date.now(),
    };

    await onAddElement(snapCard, "SCREEN_FREEZE");
    toast({ description: "Screen snapshot pinned to this slide." });
  }, [
    canEditBoard,
    currentSlideIndex,
    localScreenPlacement,
    localUserId,
    localUserName,
    onAddElement,
    screenSharingParticipant?.name,
  ]);

  // Convert client pointer coordinates -> virtual slide coordinates (0..1600, 0..1000)
  const clientToVirtualPoint = useCallback(
    (clientX: number, clientY: number): BoardPoint => {
      const surface = slideSurfaceRef.current;
      if (!surface) return { x: 0, y: 0 };
      const rect = surface.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
      const x = Math.max(
        0,
        Math.min(
          BOARD_VIRTUAL_WIDTH,
          ((clientX - rect.left) / rect.width) * BOARD_VIRTUAL_WIDTH
        )
      );
      const y = Math.max(
        0,
        Math.min(
          BOARD_VIRTUAL_HEIGHT,
          ((clientY - rect.top) / rect.height) * BOARD_VIRTUAL_HEIGHT
        )
      );
      return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
    },
    []
  );

  const spawnNoteCard = useCallback(
    async (
      kind: "text" | "sticky",
      rawX = 120,
      rawY = 90,
      initialText = ""
    ) => {
      if (!canEditBoard) return;
      const offset = (slideCards.length % 6) * 26;
      const defaultW = kind === "sticky" ? 280 : 340;
      const defaultH = kind === "sticky" ? 200 : 140;
      const box = clampPlacement(
        rawX + offset,
        rawY + offset,
        defaultW,
        defaultH
      );

      const note: BoardNoteElement = {
        id: crypto.randomUUID(),
        kind,
        slideIndex: currentSlideIndex,
        ...box,
        text:
          initialText ||
          (kind === "sticky"
            ? "Type key takeaway..."
            : "Click to edit board text..."),
        color:
          kind === "sticky"
            ? STICKY_COLORS[slideCards.length % STICKY_COLORS.length]
            : "#151a22",
        authorId: localUserId,
        authorName: localUserName,
        createdAt: Date.now(),
      };
      await onAddElement(note, "ELEMENT_ADD");
      setActiveTool("select");
    },
    [
      canEditBoard,
      currentSlideIndex,
      localUserId,
      localUserName,
      onAddElement,
      slideCards.length,
    ]
  );

  const addImageBlobToBoard = useCallback(
    async (blob: Blob, label = "Screenshot") => {
      if (!canEditBoard) return;
      try {
        const { dataUrl, width, height } =
          await compressImageFileToDataUrl(blob);
        const maxCardW = 560;
        const maxCardH = 460;
        const scale = Math.min(
          1,
          maxCardW / Math.max(width, 1),
          maxCardH / Math.max(height, 1)
        );
        const cardW = Math.max(220, Math.round(width * scale));
        const cardH = Math.max(140, Math.round(height * scale));
        const offset = (slideCards.length % 5) * 28;
        const box = clampPlacement(96 + offset, 64 + offset, cardW, cardH);

        const imgCard: BoardImageElement = {
          id: crypto.randomUUID(),
          kind: "image",
          slideIndex: currentSlideIndex,
          ...box,
          dataUrl,
          caption: `${label} · ${localUserName}`,
          authorId: localUserId,
          authorName: localUserName,
          createdAt: Date.now(),
        };
        await onAddElement(imgCard, "ELEMENT_ADD");
        toast({
          description: `Added to Slide ${currentSlideIndex + 1}. Drag the corner handle to resize.`,
        });
      } catch {
        toast({
          title: "Could not paste image",
          description: "Try a standard PNG, JPEG, or WebP screenshot.",
        });
      }
    },
    [
      canEditBoard,
      currentSlideIndex,
      localUserId,
      localUserName,
      onAddElement,
      slideCards.length,
    ]
  );

  // Global Ctrl+V / Cmd+V listener for screenshots and copied text (#7 safe bounds)
  useEffect(() => {
    if (!canEditBoard) return;

    const handleWindowPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "TEXTAREA" ||
          target.tagName === "INPUT" ||
          target.isContentEditable)
      ) {
        return;
      }

      const items = event.clipboardData?.items;
      if (!items) return;

      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            event.preventDefault();
            void addImageBlobToBoard(blob, "Screenshot");
            return;
          }
        }
      }

      const pastedText = event.clipboardData?.getData("text/plain")?.trim();
      if (pastedText) {
        event.preventDefault();
        void spawnNoteCard("text", 120, 80, pastedText.slice(0, 1200));
        toast({
          description: `Pasted text onto Slide ${currentSlideIndex + 1}.`,
        });
      }
    };

    window.addEventListener("paste", handleWindowPaste);
    return () => window.removeEventListener("paste", handleWindowPaste);
  }, [addImageBlobToBoard, canEditBoard, currentSlideIndex, spawnNoteCard]);

  // Update & broadcast live Laser Pointer on cursor move or drag (#4)
  const emitLaserAtPoint = useCallback(
    (pt: BoardPoint) => {
      const laser = localLaserRef.current;
      if (laser.clearTimer) {
        window.clearTimeout(laser.clearTimer);
      }
      laser.cursor = pt;
      const last = laser.points[laser.points.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 2.5) {
        laser.points = [...laser.points.slice(-20), pt];
      }
      paintCanvasFromRefs();
      onBroadcastLaser(
        `laser-${localUserId}`,
        pt,
        laser.points,
        "#f43f5e"
      );

      laser.clearTimer = window.setTimeout(() => {
        localLaserRef.current.points = [];
        paintCanvasFromRefs();
      }, 360);
    },
    [localUserId, onBroadcastLaser, paintCanvasFromRefs]
  );

  const handleCanvasPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!canEditBoard) return;
    const pt = clientToVirtualPoint(e.clientX, e.clientY);

    if (activeTool === "laser") {
      emitLaserAtPoint(pt);
      return;
    }

    if (activeTool === "text" || activeTool === "sticky") {
      void spawnNoteCard(activeTool, pt.x, pt.y);
      return;
    }

    if (activeTool === "eraser") {
      const hit = [...slideStrokesRef.current]
        .reverse()
        .find((s) =>
          s.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) <= 28)
        );
      if (hit) {
        // Remove optimistically from ref immediately so erase feels instant
        slideStrokesRef.current = slideStrokesRef.current.filter(
          (s) => s.id !== hit.id
        );
        paintCanvasFromRefs();
        onDeleteElement(hit.id);
      }
      return;
    }

    if (activeTool === "pen" || activeTool === "highlighter") {
      e.currentTarget.setPointerCapture(e.pointerId);
      activeStrokeRef.current = {
        id: crypto.randomUUID(),
        tool: activeTool,
        color: strokeColorRef.current,
        width: activeTool === "highlighter" ? 22 : 4.5,
        points: [pt],
      };
      paintCanvasFromRefs();
    }
  };

  const handleCanvasPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!canEditBoard) return;
    const pt = clientToVirtualPoint(e.clientX, e.clientY);

    if (activeTool === "laser") {
      emitLaserAtPoint(pt);
      return;
    }

    const active = activeStrokeRef.current;
    if (!active) return;

    const prev = active.points[active.points.length - 1];
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 2.5) return;

    active.points.push(pt);
    paintCanvasFromRefs();
  };

  // Race-free stroke commit (#6): optimistically push into slideStrokesRef BEFORE clearing activeStrokeRef
  const finishCanvasStroke = () => {
    const active = activeStrokeRef.current;
    if (!active) return;

    if (active.points.length >= 1 && canEditBoard) {
      // Ensure single-dot clicks also persist cleanly as a 2-point micro segment
      const normalizedPoints =
        active.points.length === 1
          ? [
              active.points[0],
              { x: active.points[0].x + 0.5, y: active.points[0].y + 0.5 },
            ]
          : active.points;

      const strokeEl: BoardStrokeElement = {
        id: active.id,
        kind: "stroke",
        slideIndex: currentSlideIndex,
        strokeStyle: active.tool,
        color: active.color,
        width: active.width,
        points: normalizedPoints,
        authorId: localUserId,
        authorName: localUserName,
        createdAt: Date.now(),
      };

      // Optimistically commit to ref synchronously so there is ZERO frame gap while recorder saves
      slideStrokesRef.current = [...slideStrokesRef.current, strokeEl];
      activeStrokeRef.current = null;
      paintCanvasFromRefs();

      void onAddElement(strokeEl, "ELEMENT_ADD");
      return;
    }

    activeStrokeRef.current = null;
    paintCanvasFromRefs();
  };

  const handleCanvasPointerLeave = () => {
    if (localLaserRef.current.cursor) {
      localLaserRef.current.cursor = null;
      localLaserRef.current.points = [];
      paintCanvasFromRefs();
    }
  };

  // Move OR Resize any card (including Live Screen-in-Board window!) (#8)
  const beginCardInteraction = (
    e: ReactPointerEvent<HTMLElement>,
    mode: "move" | "resize",
    targetKind: "element" | "live-screen",
    id: string,
    origX: number,
    origY: number,
    origW: number,
    origH: number
  ) => {
    if (!canEditBoard) return;
    e.stopPropagation();
    e.preventDefault();
    interactionRef.current = {
      mode,
      targetKind,
      id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX,
      origY,
      origW,
      origH,
    };
  };

  useEffect(() => {
    const handleWindowPointerMove = (e: PointerEvent) => {
      const act = interactionRef.current;
      const surface = slideSurfaceRef.current;
      if (!act || !surface) return;
      const rect = surface.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dx =
        ((e.clientX - act.startClientX) / rect.width) * BOARD_VIRTUAL_WIDTH;
      const dy =
        ((e.clientY - act.startClientY) / rect.height) * BOARD_VIRTUAL_HEIGHT;

      const minW =
        act.targetKind === "live-screen" ? MIN_SCREEN_WIDTH : MIN_CARD_WIDTH;
      const minH =
        act.targetKind === "live-screen" ? MIN_SCREEN_HEIGHT : MIN_CARD_HEIGHT;

      const nextBox =
        act.mode === "move"
          ? clampPlacement(
              act.origX + dx,
              act.origY + dy,
              act.origW,
              act.origH,
              minW,
              minH
            )
          : clampPlacement(
              act.origX,
              act.origY,
              act.origW + dx,
              act.origH + dy,
              minW,
              minH
            );

      if (act.targetKind === "live-screen") {
        setLocalScreenPlacement(nextBox);
      } else {
        const match = elements.find((el) => el.id === act.id);
        if (match && match.kind !== "stroke") {
          void onUpdateElement({ ...match, ...nextBox }, false);
        }
      }
    };

    const handleWindowPointerUp = () => {
      const act = interactionRef.current;
      if (!act) return;
      interactionRef.current = null;

      if (act.targetKind === "live-screen") {
        onUpdateLiveScreenPlacement?.(localScreenPlacement);
      } else {
        const match = elements.find((el) => el.id === act.id);
        if (match && match.kind !== "stroke") {
          void onUpdateElement(match, true);
        }
      }
    };

    window.addEventListener("pointermove", handleWindowPointerMove);
    window.addEventListener("pointerup", handleWindowPointerUp);
    return () => {
      window.removeEventListener("pointermove", handleWindowPointerMove);
      window.removeEventListener("pointerup", handleWindowPointerUp);
    };
  }, [
    elements,
    localScreenPlacement,
    onUpdateElement,
    onUpdateLiveScreenPlacement,
  ]);

  // Export current slide as crisp PNG
  const handleExportSlidePng = useCallback(async () => {
    const out = document.createElement("canvas");
    out.width = BOARD_VIRTUAL_WIDTH;
    out.height = BOARD_VIRTUAL_HEIGHT;
    const ctx = out.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#0b0e14";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.strokeStyle = "rgba(255,255,255,0.04)";
    ctx.lineWidth = 1;
    for (let x = 0; x < out.width; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, out.height);
      ctx.stroke();
    }
    for (let y = 0; y < out.height; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(out.width, y);
      ctx.stroke();
    }

    for (const item of slideCards) {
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
        ctx.fillStyle = item.kind === "sticky" ? item.color : "#171c24";
        ctx.fillRect(item.x, item.y, item.width, item.height);
        ctx.fillStyle = item.kind === "sticky" ? "#0f172a" : "#f8fafc";
        ctx.font = "600 18px sans-serif";
        const lines = item.text.split("\n").slice(0, 9);
        lines.forEach((line, idx) => {
          ctx.fillText(line.slice(0, 48), item.x + 16, item.y + 34 + idx * 24);
        });
      }
    }

    if (strokeCanvasRef.current) {
      ctx.drawImage(strokeCanvasRef.current, 0, 0);
    }

    const link = document.createElement("a");
    link.download = `confo-board-slide-${currentSlideIndex + 1}.png`;
    link.href = out.toDataURL("image/png");
    link.click();
  }, [currentSlideIndex, slideCards]);

  return (
    <div
      onPaste={(e: ReactClipboardEvent<HTMLDivElement>) => {
        if (!canEditBoard) return;
        const items = e.clipboardData?.items;
        if (!items) return;
        for (const item of Array.from(items)) {
          if (item.type.startsWith("image/")) {
            const file = item.getAsFile();
            if (file) {
              e.preventDefault();
              void addImageBlobToBoard(file, "Screenshot");
              return;
            }
          }
        }
      }}
      className={cn(
        "flex flex-col overflow-hidden bg-[#0b0e14] shadow-2xl transition-all",
        isFullscreen
          ? "fixed inset-0 z-[80] h-[100dvh] w-screen rounded-none border-0"
          : "relative size-full min-h-0 rounded-2xl border border-white/10"
      )}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void addImageBlobToBoard(file, file.name.slice(0, 28));
          e.currentTarget.value = "";
        }}
      />

      {/* Smart Board Header (Title, Slide Switcher, Screen->Board + Take Snap, PNG, Full Screen) */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#11151e] px-3 py-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-bold tracking-wide text-white">Smart Board</span>
          {canEditBoard ? (
            <span className="hidden items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 lg:inline-flex">
              <PenTool size={11} />
              Speaker · Ctrl+V screenshots/text
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/25 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-200">
              <Lock size={11} />
              {pointerHolderName}&apos;s Board
            </span>
          )}
          {isSaving && (
            <span className="hidden text-[11px] text-sky-300/80 xl:inline">
              ● Saved
            </span>
          )}
        </div>

        {/* Center: Multi-Slide Navigation Bar (#3) */}
        <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-[#171d29] p-0.5">
          <button
            type="button"
            disabled={!canEditBoard || currentSlideIndex <= 0}
            onClick={() => onGoToSlide(currentSlideIndex - 1)}
            title="Previous slide"
            className="rounded-lg p-1 text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-35"
          >
            <ChevronLeft size={14} />
          </button>
          <span className="px-2 font-mono text-[11px] font-bold text-white tabular-nums">
            Slide {currentSlideIndex + 1} / {totalSlides}
          </span>
          <button
            type="button"
            disabled={!canEditBoard || currentSlideIndex >= totalSlides - 1}
            onClick={() => onGoToSlide(currentSlideIndex + 1)}
            title="Next slide"
            className="rounded-lg p-1 text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-35"
          >
            <ChevronRight size={14} />
          </button>
          {canEditBoard && (
            <button
              type="button"
              onClick={onAddNewSlide}
              title="Add a new blank slide"
              className="inline-flex items-center gap-0.5 rounded-lg bg-sky-400/15 px-2 py-1 text-[11px] font-bold text-sky-300 transition hover:bg-sky-400/25"
            >
              <Plus size={12} />
              <span className="hidden sm:inline">New Slide</span>
            </button>
          )}
        </div>

        {/* Right: Screen-in-Board, Take Snap, Export PNG, & Full Screen (#1, #8, #9) */}
        <div className="flex items-center gap-1.5">
          {canEditBoard && screenSharingParticipant && (
            <button
              type="button"
              onClick={() => void handleTakeScreenSnap()}
              title="Capture current screen frame onto this slide"
              className="inline-flex items-center gap-1 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/25"
            >
              <Camera size={13} />
              <span>Take Snap</span>
            </button>
          )}

          {canEditBoard && (
            <button
              type="button"
              onClick={() => void handleToggleScreenInBoard()}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold transition",
                isLocalScreenSharing
                  ? "bg-rose-500/90 text-white hover:bg-rose-500"
                  : "border border-sky-400/40 bg-sky-400/15 text-sky-300 hover:bg-sky-400/25"
              )}
            >
              {isLocalScreenSharing ? (
                <>
                  <MonitorStop size={13} />
                  <span>Stop Screen</span>
                </>
              ) : (
                <>
                  <MonitorUp size={13} />
                  <span className="hidden sm:inline">Screen → Board</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleExportSlidePng()}
            title="Download current slide as PNG"
            className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-[#171c26] px-2.5 py-1 text-slate-200 transition hover:bg-white/10"
          >
            <Download size={13} />
            <span className="hidden md:inline">PNG</span>
          </button>

          <button
            type="button"
            onClick={() => void handleToggleFullscreen()}
            title={
              isFullscreen
                ? "Exit Smart Board Full Screen"
                : "Expand Smart Board Full Screen"
            }
            aria-label={
              isFullscreen
                ? "Exit Smart Board Full Screen"
                : "Expand Smart Board Full Screen"
            }
            className={cn(
              "inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 font-semibold transition",
              isFullscreen
                ? "border-sky-400 bg-sky-400 text-slate-950 hover:bg-sky-300"
                : "border-white/10 bg-[#171c26] text-slate-200 hover:bg-white/10"
            )}
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            <span className="hidden sm:inline">
              {isFullscreen ? "Exit Full" : "Full Screen"}
            </span>
          </button>
        </div>
      </div>

      {/* Fixed Non-Scrolling Board Body Fitted to Current Window View Size (#2, #3, #7) */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Dedicated Left Creator Dock (Never overlaps or clips slide content!) */}
        {canEditBoard && (
          <aside
            aria-label="Smart Board Tools"
            className="flex w-11 shrink-0 flex-col items-center justify-between border-r border-white/10 bg-[#10151f] py-2 sm:w-12"
          >
            <div className="flex flex-col items-center gap-1">
              {[
                { id: "select", icon: MousePointer, label: "Select & Resize" },
                { id: "pen", icon: PenTool, label: "Pen Draw" },
                { id: "highlighter", icon: Highlighter, label: "Highlighter" },
                { id: "laser", icon: Radio, label: "Live Laser Pointer" },
                { id: "text", icon: Type, label: "Add Text Card" },
                { id: "sticky", icon: StickyNote, label: "Add Sticky Note" },
                { id: "eraser", icon: Eraser, label: "Erase Stroke" },
              ].map((tool) => {
                const Icon = tool.icon;
                const active = activeTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    title={tool.label}
                    aria-label={tool.label}
                    onClick={() => setActiveTool(tool.id as SmartBoardTool)}
                    className={cn(
                      "flex size-8 items-center justify-center rounded-xl transition",
                      active
                        ? "bg-sky-400 text-slate-950 shadow-md"
                        : "text-slate-300 hover:bg-white/10 hover:text-white"
                    )}
                  >
                    <Icon size={15} />
                  </button>
                );
              })}

              <button
                type="button"
                title="Insert Photo or Screenshot"
                aria-label="Insert Photo or Screenshot"
                onClick={() => fileInputRef.current?.click()}
                className="flex size-8 items-center justify-center rounded-xl text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                <ImagePlus size={15} />
              </button>

              {/* Color Swatches */}
              <div className="mt-1 grid grid-cols-2 gap-1 px-1">
                {COLOR_PALETTE.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    title={c.label}
                    onClick={() => setStrokeColor(c.value)}
                    className={cn(
                      "size-3.5 rounded-full border transition",
                      strokeColor === c.value
                        ? "scale-125 border-white ring-2 ring-sky-400/60"
                        : "border-black/40 opacity-80 hover:opacity-100"
                    )}
                    style={{ backgroundColor: c.value }}
                  />
                ))}
              </div>
            </div>

            <div className="flex flex-col items-center gap-1 pt-1">
              <button
                type="button"
                title="Undo last item on this slide"
                aria-label="Undo last item on this slide"
                onClick={onUndo}
                className="flex size-8 items-center justify-center rounded-xl text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                <RotateCcw size={14} />
              </button>
              <button
                type="button"
                title="Clear current slide"
                aria-label="Clear current slide"
                onClick={onClearBoard}
                className="flex size-8 items-center justify-center rounded-xl text-rose-300 transition hover:bg-rose-500/20 hover:text-rose-200"
              >
                <Trash2 size={14} />
              </button>
            </div>
          </aside>
        )}

        {/* 100% Window-Fitted Fixed Slide Surface (No Scrollbars, Zero Header Clipping) */}
        <div
          ref={slideSurfaceRef}
          className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-[#0d121a]"
          style={{
            backgroundImage:
              "radial-gradient(rgba(148, 163, 184, 0.14) 1px, transparent 1px)",
            backgroundSize: "24px 24px",
          }}
        >
          {/* Empty-slide watermark */}
          {slideElements.length === 0 && !screenSharingParticipant && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 p-6 text-center">
              <p className="text-sm font-semibold text-slate-300">
                Slide {currentSlideIndex + 1} · Shared Smart Board
              </p>
              <p className="max-w-md text-xs text-slate-500">
                {canEditBoard
                  ? "Draw, press Ctrl+V to paste screenshots/text, share your live screen inside a resizable board frame, or add a new slide when this one fills up."
                  : `${pointerHolderName} holds the Pointer and controls Slide ${
                      currentSlideIndex + 1
                    }.`}
              </p>
            </div>
          )}

          {/* Layer 1: Resizable & Draggable Cards + Crystal-Clear Embedded Live Screen Frame */}
          <div className="absolute inset-0 overflow-hidden">
            {/* Embedded Live Screen-in-Board Window (#8, #9) */}
            {screenSharingParticipant && (
              <div
                style={{
                  left: `${(localScreenPlacement.x / BOARD_VIRTUAL_WIDTH) * 100}%`,
                  top: `${(localScreenPlacement.y / BOARD_VIRTUAL_HEIGHT) * 100}%`,
                  width: `${(localScreenPlacement.width / BOARD_VIRTUAL_WIDTH) * 100}%`,
                  height: `${(localScreenPlacement.height / BOARD_VIRTUAL_HEIGHT) * 100}%`,
                }}
                className="absolute z-10 flex flex-col overflow-hidden rounded-xl border-2 border-sky-400 bg-[#06080c] shadow-2xl"
              >
                {/* Drag Handle Bar */}
                <div
                  onPointerDown={(e) =>
                    beginCardInteraction(
                      e,
                      "move",
                      "live-screen",
                      "live-screen",
                      localScreenPlacement.x,
                      localScreenPlacement.y,
                      localScreenPlacement.width,
                      localScreenPlacement.height
                    )
                  }
                  className={cn(
                    "flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#101826] px-2.5 py-1 text-[11px] font-bold text-sky-200",
                    canEditBoard && "cursor-move"
                  )}
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <GripHorizontal size={12} className="text-sky-400" />
                    <span className="size-2 rounded-full bg-emerald-400" />
                    <span className="truncate">
                      {screenSharingParticipant.name || "Speaker"}&apos;s Live
                      Screen
                    </span>
                  </span>
                  {canEditBoard && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => void handleTakeScreenSnap()}
                        title="Pin current screen frame onto this slide"
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/35"
                      >
                        <Camera size={11} /> Take Snap
                      </button>
                      {isLocalScreenSharing && (
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => void handleToggleScreenInBoard()}
                          className="rounded-md bg-rose-500/85 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-rose-500"
                        >
                          Stop
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Unblurred Direct Screen Video Stream */}
                <div className="relative min-h-0 flex-1 bg-[#06080c]">
                  <LiveScreenFeed
                    participant={screenSharingParticipant}
                    localScreenStream={localScreenStream}
                    onVideoElement={(el) => {
                      liveVideoElRef.current = el;
                    }}
                  />
                </div>

                {/* Drag-to-Resize Corner Handle */}
                {canEditBoard && (
                  <div
                    onPointerDown={(e) =>
                      beginCardInteraction(
                        e,
                        "resize",
                        "live-screen",
                        "live-screen",
                        localScreenPlacement.x,
                        localScreenPlacement.y,
                        localScreenPlacement.width,
                        localScreenPlacement.height
                      )
                    }
                    title="Drag to resize screen frame"
                    className="absolute bottom-0 right-0 z-30 flex size-6 cursor-nwse-resize items-end justify-end rounded-tl-lg bg-sky-400/90 p-1 text-slate-950 shadow"
                  >
                    <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                      <path
                        d="M9 1L1 9M9 5L5 9"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                      />
                    </svg>
                  </div>
                )}
              </div>
            )}

            {/* Resizable & Draggable Slide Cards (Screenshots, Screen Snaps, Sticky Notes, Text) */}
            {slideCards.map((item) => {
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
                      "group absolute z-10 flex flex-col overflow-hidden rounded-xl border bg-[#10151f] shadow-xl",
                      item.kind === "frozen-screen"
                        ? "border-emerald-400/45"
                        : "border-white/15"
                    )}
                  >
                    <div
                      onPointerDown={(e) =>
                        beginCardInteraction(
                          e,
                          "move",
                          "element",
                          item.id,
                          item.x,
                          item.y,
                          item.width,
                          item.height
                        )
                      }
                      className={cn(
                        "flex shrink-0 items-center justify-between gap-1 bg-black/75 px-2.5 py-1 text-[10px] font-semibold text-slate-200",
                        canEditBoard && "cursor-move"
                      )}
                    >
                      <span className="truncate">
                        {item.kind === "frozen-screen" ? "📸 " : "🖼 "}
                        {item.caption || item.authorName}
                      </span>
                      {canEditBoard && (
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => onDeleteElement(item.id)}
                          aria-label="Remove from slide"
                          className="rounded p-0.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>
                    <div className="relative min-h-0 flex-1 bg-[#080b10]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.dataUrl}
                        alt={item.caption || "Board visual"}
                        draggable={false}
                        className="size-full select-none object-contain"
                      />
                    </div>
                    {canEditBoard && (
                      <div
                        onPointerDown={(e) =>
                          beginCardInteraction(
                            e,
                            "resize",
                            "element",
                            item.id,
                            item.x,
                            item.y,
                            item.width,
                            item.height
                          )
                        }
                        title="Drag to resize"
                        className="absolute bottom-0 right-0 z-30 flex size-5 cursor-nwse-resize items-end justify-end rounded-tl-md bg-white/80 p-0.5 text-slate-950 opacity-80 transition group-hover:opacity-100"
                      >
                        <svg width="9" height="9" viewBox="0 0 10 10" fill="none">
                          <path
                            d="M9 1L1 9M9 5L5 9"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                          />
                        </svg>
                      </div>
                    )}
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
                      : "rgba(21, 26, 36, 0.95)",
                  }}
                  className={cn(
                    "group absolute z-10 flex flex-col overflow-hidden rounded-xl border p-2.5 shadow-xl",
                    isSticky
                      ? "border-black/15 text-slate-900"
                      : "border-sky-400/35 text-white backdrop-blur-sm"
                  )}
                >
                  <div
                    onPointerDown={(e) =>
                      beginCardInteraction(
                        e,
                        "move",
                        "element",
                        item.id,
                        item.x,
                        item.y,
                        item.width,
                        item.height
                      )
                    }
                    className={cn(
                      "mb-1 flex shrink-0 items-center justify-between gap-1 text-[10px] font-bold opacity-75",
                      canEditBoard && "cursor-move"
                    )}
                  >
                    <span className="truncate">{item.authorName}</span>
                    {canEditBoard && (
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => onDeleteElement(item.id)}
                        aria-label="Delete note"
                        className="rounded p-0.5 hover:bg-black/15"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                  {canEditBoard ? (
                    <textarea
                      value={item.text}
                      onChange={(e) =>
                        void onUpdateElement(
                          { ...item, text: e.target.value },
                          false
                        )
                      }
                      onBlur={(e) =>
                        void onUpdateElement(
                          { ...item, text: e.target.value },
                          true
                        )
                      }
                      className={cn(
                        "min-h-0 w-full flex-1 resize-none bg-transparent text-xs font-medium leading-relaxed focus:outline-none",
                        isSticky
                          ? "text-slate-900 placeholder:text-slate-600"
                          : "text-slate-100 placeholder:text-slate-400"
                      )}
                    />
                  ) : (
                    <p className="min-h-0 flex-1 overflow-hidden whitespace-pre-wrap break-words text-xs font-medium leading-relaxed">
                      {item.text}
                    </p>
                  )}

                  {canEditBoard && (
                    <div
                      onPointerDown={(e) =>
                        beginCardInteraction(
                          e,
                          "resize",
                          "element",
                          item.id,
                          item.x,
                          item.y,
                          item.width,
                          item.height
                        )
                      }
                      title="Drag to resize note"
                      className={cn(
                        "absolute bottom-0 right-0 z-30 flex size-5 cursor-nwse-resize items-end justify-end rounded-tl-md p-0.5 opacity-75 transition group-hover:opacity-100",
                        isSticky
                          ? "bg-black/20 text-slate-900"
                          : "bg-sky-400/80 text-slate-950"
                      )}
                    >
                      <svg width="9" height="9" viewBox="0 0 10 10" fill="none">
                        <path
                          d="M9 1L1 9M9 5L5 9"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                        />
                      </svg>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Layer 2: Strokes & Laser Pointer Canvas */}
          <canvas
            ref={strokeCanvasRef}
            width={BOARD_VIRTUAL_WIDTH}
            height={BOARD_VIRTUAL_HEIGHT}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={finishCanvasStroke}
            onPointerCancel={finishCanvasStroke}
            onPointerLeave={handleCanvasPointerLeave}
            className={cn(
              "absolute inset-0 z-20 size-full",
              !canEditBoard || activeTool === "select"
                ? "pointer-events-none"
                : "cursor-crosshair touch-none"
            )}
          />
        </div>
      </div>
    </div>
  );
}
