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
  Download,
  Eraser,
  Highlighter,
  ImagePlus,
  Lock,
  MonitorStop,
  MonitorUp,
  MousePointer,
  PenTool,
  Radio,
  RotateCcw,
  StickyNote,
  Trash2,
  Type,
  X,
  ZoomIn,
  ZoomOut,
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
  remoteLasers: LaserTrailPayload[];
  canEditBoard: boolean;
  pointerHolderName: string;
  localUserId: string;
  localUserName: string;
  isSaving?: boolean;
  liveScreenPlacement?: LiveScreenCardPlacement;
  onUpdateLiveScreenPlacement?: (placement: LiveScreenCardPlacement) => void;
  onAddElement: (
    el: SmartBoardElement,
    eventType?: "ELEMENT_ADD" | "SCREEN_FREEZE"
  ) => Promise<void> | void;
  onUpdateElement: (el: SmartBoardElement, commitToTimeline?: boolean) => Promise<void> | void;
  onDeleteElement: (id: string) => void;
  onUndo: () => void;
  onClearBoard: () => void;
  onBroadcastLaser: (strokeId: string, points: BoardPoint[], color?: string) => void;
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

async function compressImageFileToDataUrl(
  file: Blob,
  maxDimension = 1100,
  quality = 0.8
): Promise<{ dataUrl: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image"));
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => reject(new Error("Invalid image format"));
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height, 1));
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

export default function SmartBoard({
  elements,
  remoteLasers,
  canEditBoard,
  pointerHolderName,
  localUserId,
  localUserName,
  isSaving = false,
  liveScreenPlacement,
  onUpdateLiveScreenPlacement,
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
  const { isMute: isScreenShareOff } = useScreenShareState();
  const isLocalScreenSharing = !isScreenShareOff;

  const [activeTool, setActiveTool] = useState<SmartBoardTool>("pen");
  const [strokeColor, setStrokeColor] = useState<string>("#38bdf8");
  const [zoom, setZoom] = useState<number>(1);

  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const strokeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const liveScreenContainerRef = useRef<HTMLDivElement | null>(null);

  // Rolling frame buffer so even browser-level "Stop sharing" pins a crisp non-black frame onto the Smart Board
  const lastCapturedScreenFrameRef = useRef<{
    dataUrl: string;
    aspect: number;
    sharerName: string;
  } | null>(null);
  const wasLocalSharingRef = useRef<boolean>(false);
  const manualFreezeTriggeredRef = useRef<boolean>(false);

  // Active pointer stroke state
  const activeStrokeRef = useRef<{
    id: string;
    tool: "pen" | "highlighter" | "laser";
    points: BoardPoint[];
  } | null>(null);
  const [localLaserTrail, setLocalLaserTrail] = useState<BoardPoint[]>([]);

  // Card drag state
  const dragStateRef = useRef<{
    kind: "element" | "live-screen";
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const [localScreenPlacement, setLocalScreenPlacement] =
    useState<LiveScreenCardPlacement>(
      liveScreenPlacement ?? DEFAULT_LIVE_SCREEN_PLACEMENT
    );

  useEffect(() => {
    if (liveScreenPlacement) {
      setLocalScreenPlacement(liveScreenPlacement);
    }
  }, [liveScreenPlacement]);

  const screenSharingParticipant: StreamVideoParticipant | null = useMemo(
    () => participants.find((p) => Boolean(p.screenShareStream)) ?? null,
    [participants]
  );

  const strokes = useMemo(
    () =>
      elements.filter(
        (el): el is BoardStrokeElement => el.kind === "stroke"
      ),
    [elements]
  );

  const cardElements = useMemo(
    () =>
      elements.filter(
        (el): el is BoardNoteElement | BoardImageElement => el.kind !== "stroke"
      ),
    [elements]
  );

  // Capture current frame from the embedded live screen-share video element
  const captureLiveScreenFrame = useCallback((): {
    dataUrl: string;
    aspect: number;
    sharerName: string;
  } | null => {
    const container = liveScreenContainerRef.current;
    if (!container) return null;
    const videoEl = container.querySelector("video");
    if (!videoEl || videoEl.videoWidth <= 0 || videoEl.videoHeight <= 0) {
      return null;
    }
    const maxW = 1150;
    const scale = Math.min(1, maxW / videoEl.videoWidth);
    const w = Math.max(1, Math.round(videoEl.videoWidth * scale));
    const h = Math.max(1, Math.round(videoEl.videoHeight * scale));
    const offscreen = document.createElement("canvas");
    offscreen.width = w;
    offscreen.height = h;
    const ctx = offscreen.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(videoEl, 0, 0, w, h);
    const dataUrl = offscreen.toDataURL("image/webp", 0.82);
    return {
      dataUrl,
      aspect: w / h,
      sharerName: screenSharingParticipant?.name || localUserName || "Speaker",
    };
  }, [localUserName, screenSharingParticipant?.name]);

  // Periodically cache non-black frames while local user is sharing screen inside the board
  useEffect(() => {
    if (!isLocalScreenSharing || !screenSharingParticipant) return;
    const interval = window.setInterval(() => {
      const snap = captureLiveScreenFrame();
      if (snap) {
        lastCapturedScreenFrameRef.current = snap;
      }
    }, 900);
    return () => window.clearInterval(interval);
  }, [captureLiveScreenFrame, isLocalScreenSharing, screenSharingParticipant]);

  const pinScreenSnapshotToBoard = useCallback(
    async (
      snapshot: { dataUrl: string; aspect: number; sharerName: string },
      captionPrefix = "Frozen Screen"
    ) => {
      if (!canEditBoard) return;
      const placement = localScreenPlacement;
      const frozenCard: BoardImageElement = {
        id: crypto.randomUUID(),
        kind: "frozen-screen",
        x: placement.x,
        y: placement.y,
        width: placement.width,
        height: Math.round(placement.width / Math.max(snapshot.aspect, 0.5)),
        dataUrl: snapshot.dataUrl,
        caption: `${captionPrefix} · ${snapshot.sharerName}`,
        authorId: localUserId,
        authorName: localUserName,
        createdAt: Date.now(),
      };
      await onAddElement(frozenCard, "SCREEN_FREEZE");
      toast({
        description: "Screen snapshot pinned to the Smart Board.",
      });
    },
    [canEditBoard, localScreenPlacement, localUserId, localUserName, onAddElement]
  );

  // Auto-freeze last frame onto Smart Board when local presenter stops screen sharing (even via browser native bar)
  useEffect(() => {
    if (isLocalScreenSharing) {
      wasLocalSharingRef.current = true;
      manualFreezeTriggeredRef.current = false;
      return;
    }
    if (wasLocalSharingRef.current) {
      wasLocalSharingRef.current = false;
      if (!manualFreezeTriggeredRef.current && lastCapturedScreenFrameRef.current && canEditBoard) {
        const cached = lastCapturedScreenFrameRef.current;
        lastCapturedScreenFrameRef.current = null;
        void pinScreenSnapshotToBoard(cached, "Shared Screen");
      }
    }
  }, [canEditBoard, isLocalScreenSharing, pinScreenSnapshotToBoard]);

  const handleToggleScreenInBoard = useCallback(async () => {
    if (!call || !canEditBoard) return;
    try {
      if (isLocalScreenSharing) {
        manualFreezeTriggeredRef.current = true;
        const freshSnap = captureLiveScreenFrame() ?? lastCapturedScreenFrameRef.current;
        await call.screenShare.disable();
        if (freshSnap) {
          lastCapturedScreenFrameRef.current = null;
          await pinScreenSnapshotToBoard(freshSnap, "Shared Screen");
        }
      } else {
        await call.screenShare.enable();
      }
    } catch {
      toast({
        title: "Screen share cancelled",
        description: "Allow browser screen-capture permission to project into the Smart Board.",
      });
    }
  }, [
    call,
    canEditBoard,
    captureLiveScreenFrame,
    isLocalScreenSharing,
    pinScreenSnapshotToBoard,
  ]);

  const handleManualSnapLiveScreen = useCallback(async () => {
    if (!canEditBoard) return;
    const snap = captureLiveScreenFrame() ?? lastCapturedScreenFrameRef.current;
    if (!snap) {
      toast({ description: "Wait a moment for the video frame to load." });
      return;
    }
    await pinScreenSnapshotToBoard(snap, "Pinned Frame");
  }, [canEditBoard, captureLiveScreenFrame, pinScreenSnapshotToBoard]);

  // Convert client pointer coordinates -> virtual board coordinates (0..1600, 0..1000)
  const clientToVirtualPoint = useCallback((clientX: number, clientY: number): BoardPoint => {
    const canvas = strokeCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
    const x = Math.max(
      0,
      Math.min(BOARD_VIRTUAL_WIDTH, ((clientX - rect.left) / rect.width) * BOARD_VIRTUAL_WIDTH)
    );
    const y = Math.max(
      0,
      Math.min(BOARD_VIRTUAL_HEIGHT, ((clientY - rect.top) / rect.height) * BOARD_VIRTUAL_HEIGHT)
    );
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  }, []);

  // Redraw vector strokes + local/remote live laser trails
  const redrawCanvas = useCallback(() => {
    const canvas = strokeCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, BOARD_VIRTUAL_WIDTH, BOARD_VIRTUAL_HEIGHT);

    const renderPath = (
      pts: BoardPoint[],
      color: string,
      width: number,
      alpha = 1,
      glow = false
    ) => {
      if (pts.length < 2) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (glow) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 14;
      }
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.stroke();
      ctx.restore();
    };

    for (const s of strokes) {
      renderPath(
        s.points,
        s.color,
        s.width,
        s.strokeStyle === "highlighter" ? 0.36 : 1,
        false
      );
    }

    // Active in-progress local stroke
    const active = activeStrokeRef.current;
    if (active && active.tool !== "laser") {
      renderPath(
        active.points,
        strokeColor,
        active.tool === "highlighter" ? 22 : 4,
        active.tool === "highlighter" ? 0.36 : 1,
        false
      );
    }

    // Local live laser
    if (localLaserTrail.length > 1) {
      renderPath(localLaserTrail, "#f43f5e", 5, 0.92, true);
    }

    // Remote live lasers
    for (const laser of remoteLasers) {
      renderPath(laser.points, laser.color || "#f43f5e", 5, 0.9, true);
    }
  }, [localLaserTrail, remoteLasers, strokeColor, strokes]);

  useEffect(() => {
    redrawCanvas();
  }, [redrawCanvas]);

  // Add text or sticky note card
  const spawnNoteCard = useCallback(
    async (kind: "text" | "sticky", x = 220, y = 160, initialText = "") => {
      if (!canEditBoard) return;
      const offset = (cardElements.length % 6) * 28;
      const note: BoardNoteElement = {
        id: crypto.randomUUID(),
        kind,
        x: Math.min(BOARD_VIRTUAL_WIDTH - 320, x + offset),
        y: Math.min(BOARD_VIRTUAL_HEIGHT - 220, y + offset),
        width: kind === "sticky" ? 270 : 320,
        height: kind === "sticky" ? 190 : 130,
        text:
          initialText ||
          (kind === "sticky" ? "Type key takeaway..." : "Click to edit board text..."),
        color:
          kind === "sticky"
            ? STICKY_COLORS[cardElements.length % STICKY_COLORS.length]
            : "#151a22",
        authorId: localUserId,
        authorName: localUserName,
        createdAt: Date.now(),
      };
      await onAddElement(note, "ELEMENT_ADD");
      setActiveTool("select");
    },
    [canEditBoard, cardElements.length, localUserId, localUserName, onAddElement]
  );

  // Add uploaded or clipboard-pasted image/screenshot
  const addImageBlobToBoard = useCallback(
    async (blob: Blob, label = "Pasted Screenshot") => {
      if (!canEditBoard) return;
      try {
        const { dataUrl, width, height } = await compressImageFileToDataUrl(blob);
        const maxCardW = 540;
        const scale = Math.min(1, maxCardW / Math.max(width, 1));
        const cardW = Math.max(220, Math.round(width * scale));
        const cardH = Math.max(150, Math.round(height * scale));
        const offset = (cardElements.length % 5) * 30;

        const imgCard: BoardImageElement = {
          id: crypto.randomUUID(),
          kind: "image",
          x: 180 + offset,
          y: 120 + offset,
          width: cardW,
          height: cardH,
          dataUrl,
          caption: `${label} · ${localUserName}`,
          authorId: localUserId,
          authorName: localUserName,
          createdAt: Date.now(),
        };
        await onAddElement(imgCard, "ELEMENT_ADD");
        toast({ description: "Image added to the Smart Board." });
      } catch {
        toast({
          title: "Could not paste image",
          description: "Try a standard PNG, JPEG, or WebP screenshot.",
        });
      }
    },
    [canEditBoard, cardElements.length, localUserId, localUserName, onAddElement]
  );

  // Global Ctrl+V / Cmd+V listener so Pointer holder can paste screenshots or copied text directly!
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
        void spawnNoteCard("text", 240, 180, pastedText.slice(0, 1200));
        toast({ description: "Pasted text onto the Smart Board." });
      }
    };

    window.addEventListener("paste", handleWindowPaste);
    return () => window.removeEventListener("paste", handleWindowPaste);
  }, [addImageBlobToBoard, canEditBoard, spawnNoteCard]);

  // Canvas pointer events
  const handleCanvasPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!canEditBoard) return;
    const pt = clientToVirtualPoint(e.clientX, e.clientY);

    if (activeTool === "text" || activeTool === "sticky") {
      void spawnNoteCard(activeTool, pt.x, pt.y);
      return;
    }

    if (activeTool === "eraser") {
      // Hit-test nearest stroke within 28 virtual px
      const hit = [...strokes].reverse().find((s) =>
        s.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) <= 28)
      );
      if (hit) {
        onDeleteElement(hit.id);
      }
      return;
    }

    if (activeTool === "pen" || activeTool === "highlighter" || activeTool === "laser") {
      e.currentTarget.setPointerCapture(e.pointerId);
      const id = crypto.randomUUID();
      activeStrokeRef.current = {
        id,
        tool: activeTool,
        points: [pt],
      };
      if (activeTool === "laser") {
        setLocalLaserTrail([pt]);
      }
      redrawCanvas();
    }
  };

  const handleCanvasPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const active = activeStrokeRef.current;
    if (!active || !canEditBoard) return;
    const pt = clientToVirtualPoint(e.clientX, e.clientY);
    const prev = active.points[active.points.length - 1];
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 3) return;

    active.points.push(pt);

    if (active.tool === "laser") {
      const sliced = active.points.slice(-26);
      setLocalLaserTrail(sliced);
      onBroadcastLaser(active.id, sliced, "#f43f5e");
    } else {
      redrawCanvas();
    }
  };

  const finishCanvasStroke = async () => {
    const active = activeStrokeRef.current;
    if (!active) return;
    activeStrokeRef.current = null;

    if (active.tool === "laser") {
      window.setTimeout(() => setLocalLaserTrail([]), 450);
      return;
    }

    if (active.points.length >= 2 && canEditBoard) {
      const strokeEl: BoardStrokeElement = {
        id: active.id,
        kind: "stroke",
        strokeStyle: active.tool,
        color: strokeColor,
        width: active.tool === "highlighter" ? 22 : 4,
        points: active.points,
        authorId: localUserId,
        authorName: localUserName,
        createdAt: Date.now(),
      };
      await onAddElement(strokeEl, "ELEMENT_ADD");
    }
    redrawCanvas();
  };

  // Dragging cards (notes, screenshots, frozen screens, and live Screen-in-Board window)
  const startCardDrag = (
    e: ReactPointerEvent<HTMLElement>,
    kind: "element" | "live-screen",
    id: string,
    origX: number,
    origY: number
  ) => {
    if (!canEditBoard) return;
    e.stopPropagation();
    dragStateRef.current = {
      kind,
      id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX,
      origY,
    };
  };

  useEffect(() => {
    const handleWindowMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      const canvas = strokeCanvasRef.current;
      if (!drag || !canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dx = ((e.clientX - drag.startClientX) / rect.width) * BOARD_VIRTUAL_WIDTH;
      const dy = ((e.clientY - drag.startClientY) / rect.height) * BOARD_VIRTUAL_HEIGHT;
      const nextX = Math.max(0, Math.min(BOARD_VIRTUAL_WIDTH - 140, Math.round(drag.origX + dx)));
      const nextY = Math.max(0, Math.min(BOARD_VIRTUAL_HEIGHT - 90, Math.round(drag.origY + dy)));

      if (drag.kind === "live-screen") {
        setLocalScreenPlacement((prev) => ({ ...prev, x: nextX, y: nextY }));
      } else {
        const match = elements.find((el) => el.id === drag.id);
        if (match && match.kind !== "stroke") {
          void onUpdateElement({ ...match, x: nextX, y: nextY }, false);
        }
      }
    };

    const handleWindowUp = () => {
      const drag = dragStateRef.current;
      if (!drag) return;
      dragStateRef.current = null;
      if (drag.kind === "live-screen") {
        onUpdateLiveScreenPlacement?.(localScreenPlacement);
      } else {
        const match = elements.find((el) => el.id === drag.id);
        if (match && match.kind !== "stroke") {
          void onUpdateElement(match, true);
        }
      }
    };

    window.addEventListener("pointermove", handleWindowMove);
    window.addEventListener("pointerup", handleWindowUp);
    return () => {
      window.removeEventListener("pointermove", handleWindowMove);
      window.removeEventListener("pointerup", handleWindowUp);
    };
  }, [elements, localScreenPlacement, onUpdateElement, onUpdateLiveScreenPlacement]);

  // Export composite Smart Board as PNG
  const handleExportPng = useCallback(async () => {
    const out = document.createElement("canvas");
    out.width = BOARD_VIRTUAL_WIDTH;
    out.height = BOARD_VIRTUAL_HEIGHT;
    const ctx = out.getContext("2d");
    if (!ctx) return;

    // Studio grid background
    ctx.fillStyle = "#0b0e13";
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

    // Draw cards
    for (const item of cardElements) {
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
        const lines = item.text.split("\n").slice(0, 8);
        lines.forEach((line, idx) => {
          ctx.fillText(line.slice(0, 46), item.x + 16, item.y + 34 + idx * 24);
        });
      }
    }

    // Overlay strokes canvas
    if (strokeCanvasRef.current) {
      ctx.drawImage(strokeCanvasRef.current, 0, 0);
    }

    const link = document.createElement("a");
    link.download = `confo-smart-board-${Date.now()}.png`;
    link.href = out.toDataURL("image/png");
    link.click();
  }, [cardElements]);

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
      className="relative flex size-full min-h-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0b0e14] shadow-2xl"
    >
      {/* Hidden file input for screenshots/photos */}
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

      {/* Smart Board Sub-Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#11151e]/95 px-3 py-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-bold tracking-wide text-white">Smart Board</span>
          {canEditBoard ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
              <PenTool size={11} />
              Speaker Mode · Ctrl+V screenshots or text
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/25 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-200">
              <Lock size={11} />
               Controlled by {pointerHolderName}
            </span>
          )}
          {isSaving && (
            <span className="hidden text-[11px] text-slate-400 sm:inline">Recording…</span>
          )}
        </div>

        {/* Zoom & Export Controls (Available to everyone!) */}
        <div className="flex items-center gap-1.5">
          {canEditBoard && (
            <button
              type="button"
              onClick={() => void handleToggleScreenInBoard()}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold transition",
                isLocalScreenSharing
                  ? "bg-amber-400 text-slate-950 hover:bg-amber-300"
                  : "border border-sky-400/40 bg-sky-400/15 text-sky-300 hover:bg-sky-400/25"
              )}
            >
              {isLocalScreenSharing ? (
                <>
                  <MonitorStop size={13} />
                  <span>Stop &amp; Keep on Board</span>
                </>
              ) : (
                <>
                  <MonitorUp size={13} />
                  <span className="hidden sm:inline">Screen → Board</span>
                </>
              )}
            </button>
          )}

          <div className="flex items-center rounded-xl border border-white/10 bg-[#171c26] p-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.25) * 100) / 100))}
              aria-label="Zoom out board"
              className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <ZoomOut size={13} />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="px-1.5 font-mono text-[11px] text-slate-300 hover:text-white"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.75, Math.round((z + 0.25) * 100) / 100))}
              aria-label="Zoom in board"
              className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <ZoomIn size={13} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleExportPng()}
            title="Download Smart Board as PNG"
            className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-[#171c26] px-2.5 py-1 text-slate-200 hover:bg-white/10"
          >
            <Download size={13} />
            <span className="hidden md:inline">PNG</span>
          </button>
        </div>
      </div>

      {/* Main Board Workspace */}
      <div
        ref={stageWrapRef}
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto p-2 sm:p-3"
        style={{
          backgroundImage:
            "radial-gradient(rgba(148, 163, 184, 0.14) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
        }}
      >
        {/* Floating Left Creator Toolbar (Pointer Holder Only) */}
        {canEditBoard && (
          <aside
            aria-label="Smart Board Tools"
            className="absolute left-2.5 top-2.5 z-30 flex flex-col gap-1 rounded-2xl border border-white/10 bg-[#141923]/95 p-1.5 shadow-2xl backdrop-blur-md"
          >
            {[
              { id: "select", icon: MousePointer, label: "Select & Move" },
              { id: "pen", icon: PenTool, label: "Pen Doodle" },
              { id: "highlighter", icon: Highlighter, label: "Highlighter" },
              { id: "laser", icon: Radio, label: "Live Laser Pointer" },
              { id: "text", icon: Type, label: "Add Text Block" },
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
                    "flex size-8 items-center justify-center rounded-xl transition sm:size-9",
                    active
                      ? "bg-sky-400 text-slate-950 shadow-md"
                      : "text-slate-300 hover:bg-white/10 hover:text-white"
                  )}
                >
                  <Icon size={16} />
                </button>
              );
            })}

            <div className="my-0.5 h-px bg-white/10" />

            <button
              type="button"
              title="Insert Photo or Screenshot"
              aria-label="Insert Photo or Screenshot"
              onClick={() => fileInputRef.current?.click()}
              className="flex size-8 items-center justify-center rounded-xl text-slate-300 transition hover:bg-white/10 hover:text-white sm:size-9"
            >
              <ImagePlus size={16} />
            </button>

            {/* Compact Stroke Color Picker */}
            <div className="grid grid-cols-2 gap-1 px-1 py-1">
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

            <div className="my-0.5 h-px bg-white/10" />

            <button
              type="button"
              title="Undo last item"
              aria-label="Undo last item"
              onClick={onUndo}
              className="flex size-8 items-center justify-center rounded-xl text-slate-300 transition hover:bg-white/10 hover:text-white sm:size-9"
            >
              <RotateCcw size={15} />
            </button>
            <button
              type="button"
              title="Clear Smart Board"
              aria-label="Clear Smart Board"
              onClick={onClearBoard}
              className="flex size-8 items-center justify-center rounded-xl text-rose-300 transition hover:bg-rose-500/20 hover:text-rose-200 sm:size-9"
            >
              <Trash2 size={15} />
            </button>
          </aside>
        )}

        {/* Scaled 16:10 Virtual Board Surface */}
        <div
          className="relative aspect-[16/10] w-full max-w-[1380px] origin-center rounded-xl border border-white/[0.07] bg-[#0e131b]/90 shadow-inner transition-transform"
          style={{
            transform: `scale(${zoom})`,
          }}
        >
          {/* Empty-state hint */}
          {elements.length === 0 && !screenSharingParticipant && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 p-6 text-center">
              <p className="text-sm font-semibold text-slate-300">
                Shared Meeting Smart Board
              </p>
              <p className="max-w-md text-xs text-slate-500">
                {canEditBoard
                  ? "Draw with the Pen, press Ctrl+V to paste any screenshot or text, or project your live screen inside this board—items stay here even after you pass the Pointer."
                  : `${pointerHolderName} currently holds the Pointer and controls this board.`}
              </p>
            </div>
          )}

          {/* Layer 1: Persistent Cards (Images, Frozen Screens, Text, Stickies) */}
          <div className="absolute inset-0 overflow-hidden">
            {/* Live Embedded "Screen-in-Board" Card */}
            {screenSharingParticipant && (
              <div
                ref={liveScreenContainerRef}
                style={{
                  left: `${(localScreenPlacement.x / BOARD_VIRTUAL_WIDTH) * 100}%`,
                  top: `${(localScreenPlacement.y / BOARD_VIRTUAL_HEIGHT) * 100}%`,
                  width: `${(localScreenPlacement.width / BOARD_VIRTUAL_WIDTH) * 100}%`,
                  height: `${(localScreenPlacement.height / BOARD_VIRTUAL_HEIGHT) * 100}%`,
                }}
                className="confo-board-screenshare absolute z-10 flex flex-col overflow-hidden rounded-xl border-2 border-sky-400 bg-[#090c10] shadow-2xl"
              >
                <div
                  onPointerDown={(e) =>
                    startCardDrag(
                      e,
                      "live-screen",
                      "live-screen",
                      localScreenPlacement.x,
                      localScreenPlacement.y
                    )
                  }
                  className={cn(
                    "flex shrink-0 items-center justify-between gap-2 bg-sky-500/20 px-2.5 py-1 text-[11px] font-bold text-sky-200 backdrop-blur-sm",
                    canEditBoard && "cursor-move"
                  )}
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <span className="size-2 animate-ping rounded-full bg-rose-400" />
                    Live Screen in Board · {screenSharingParticipant.name || "Speaker"}
                  </span>
                  {canEditBoard && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => void handleManualSnapLiveScreen()}
                        title="Pin current frame to board"
                        className="inline-flex items-center gap-1 rounded-md bg-black/50 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-black/75"
                      >
                        <Camera size={11} /> Pin Frame
                      </button>
                      {isLocalScreenSharing && (
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => void handleToggleScreenInBoard()}
                          className="rounded-md bg-amber-400 px-2 py-0.5 text-[10px] font-bold text-slate-950 hover:bg-amber-300"
                        >
                          Freeze &amp; Stop
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="relative min-h-0 flex-1">
                  <ParticipantView
                    participant={screenSharingParticipant}
                    trackType="screenShareTrack"
                    muteAudio
                  />
                </div>
              </div>
            )}

            {/* Persistent Image / Frozen Screen / Text / Sticky Cards */}
            {cardElements.map((item) => {
              const stylePos = {
                left: `${(item.x / BOARD_VIRTUAL_WIDTH) * 100}%`,
                top: `${(item.y / BOARD_VIRTUAL_HEIGHT) * 100}%`,
                width: `${(item.width / BOARD_VIRTUAL_WIDTH) * 100}%`,
                minHeight: `${(item.height / BOARD_VIRTUAL_HEIGHT) * 100}%`,
              };

              if ("dataUrl" in item) {
                return (
                  <div
                    key={item.id}
                    style={stylePos}
                    className={cn(
                      "group absolute z-10 flex flex-col overflow-hidden rounded-xl border bg-[#121720] shadow-xl",
                      item.kind === "frozen-screen"
                        ? "border-amber-400/40"
                        : "border-white/15"
                    )}
                  >
                    <div
                      onPointerDown={(e) =>
                        startCardDrag(e, "element", item.id, item.x, item.y)
                      }
                      className={cn(
                        "flex items-center justify-between gap-1 bg-black/65 px-2.5 py-1 text-[10px] font-semibold text-slate-200",
                        canEditBoard && "cursor-move"
                      )}
                    >
                      <span className="truncate">
                        {item.kind === "frozen-screen" ? "📌 " : "🖼 "}
                        {item.caption || item.authorName}
                      </span>
                      {canEditBoard && (
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => onDeleteElement(item.id)}
                          aria-label="Remove from board"
                          className="rounded p-0.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.dataUrl}
                      alt={item.caption || "Board visual"}
                      draggable={false}
                      className="h-auto w-full select-none object-contain"
                    />
                  </div>
                );
              }

              const isSticky = item.kind === "sticky";
              return (
                <div
                  key={item.id}
                  style={{
                    ...stylePos,
                    backgroundColor: isSticky ? item.color : "rgba(21, 26, 36, 0.94)",
                  }}
                  className={cn(
                    "group absolute z-10 flex flex-col rounded-xl border p-2.5 shadow-xl",
                    isSticky
                      ? "border-black/15 text-slate-900"
                      : "border-sky-400/30 text-white backdrop-blur-sm"
                  )}
                >
                  <div
                    onPointerDown={(e) =>
                      startCardDrag(e, "element", item.id, item.x, item.y)
                    }
                    className={cn(
                      "mb-1 flex items-center justify-between gap-1 text-[10px] font-bold opacity-75",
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
                      rows={isSticky ? 4 : 3}
                      className={cn(
                        "w-full flex-1 resize-none bg-transparent text-xs font-medium leading-relaxed focus:outline-none",
                        isSticky
                          ? "text-slate-900 placeholder:text-slate-600"
                          : "text-slate-100 placeholder:text-slate-400"
                      )}
                    />
                  ) : (
                    <p className="whitespace-pre-wrap break-words text-xs font-medium leading-relaxed">
                      {item.text}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {/* Layer 2: Vector Strokes & Laser Pointer Canvas (Sits above cards so Speaker can circle/annotate right over Screen Shares & Screenshots!) */}
          <canvas
            ref={strokeCanvasRef}
            width={BOARD_VIRTUAL_WIDTH}
            height={BOARD_VIRTUAL_HEIGHT}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={() => void finishCanvasStroke()}
            onPointerCancel={() => void finishCanvasStroke()}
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
