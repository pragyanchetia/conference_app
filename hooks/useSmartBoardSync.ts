"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { useCall } from "@stream-io/video-react-sdk";
import type {
  BoardPoint,
  BoardTimelineEventInput,
  BoardTimelineEventType,
  LaserTrailPayload,
  SmartBoardElement,
} from "@/types/smart-board";

interface UseSmartBoardSyncOptions {
  roomId: string;
  streamCallId: string;
  meetingStartsAt?: string | null;
  localUserId: string;
  localUserName: string;
  canEditBoard: boolean;
}

const STREAM_CUSTOM_EVENT_MAX_BYTES = 3400;

function computeMaxSlideCount(list: SmartBoardElement[]): number {
  let maxIdx = 0;
  for (const el of list) {
    const idx = typeof el.slideIndex === "number" && el.slideIndex >= 0 ? el.slideIndex : 0;
    if (idx > maxIdx) maxIdx = idx;
  }
  return maxIdx + 1;
}

export function useSmartBoardSync({
  roomId,
  streamCallId,
  meetingStartsAt,
  localUserId,
  localUserName,
  canEditBoard,
}: UseSmartBoardSyncOptions) {
  const call = useCall();

  const [elements, setElements] = useState<SmartBoardElement[]>([]);
  const [currentSlideIndex, setCurrentSlideIndex] = useState<number>(0);
  const [totalSlides, setTotalSlides] = useState<number>(1);
  const [remoteLasers, setRemoteLasers] = useState<LaserTrailPayload[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const elementsRef = useRef<SmartBoardElement[]>([]);
  const currentSlideRef = useRef<number>(0);
  const totalSlidesRef = useRef<number>(1);
  const pendingEventsRef = useRef<BoardTimelineEventInput[]>([]);
  const flushTimerRef = useRef<number | null>(null);
  const isFlushingRef = useRef<boolean>(false);
  const sessionOriginMsRef = useRef<number>(
    meetingStartsAt ? new Date(meetingStartsAt).getTime() : Date.now()
  );
  const lastLaserSentAtRef = useRef<number>(0);

  useEffect(() => {
    if (meetingStartsAt) {
      const parsed = new Date(meetingStartsAt).getTime();
      if (Number.isFinite(parsed) && parsed > 0) {
        sessionOriginMsRef.current = parsed;
      }
    }
  }, [meetingStartsAt]);

  useEffect(() => {
    elementsRef.current = elements;
  }, [elements]);

  useEffect(() => {
    currentSlideRef.current = currentSlideIndex;
  }, [currentSlideIndex]);

  useEffect(() => {
    totalSlidesRef.current = totalSlides;
  }, [totalSlides]);

  const computeOffsetMs = useCallback(() => {
    return Math.max(0, Date.now() - sessionOriginMsRef.current);
  }, []);

  const fetchLatestBoard = useCallback(async () => {
    if (!roomId || !streamCallId) return;
    // Do not clobber local in-flight edits while the active speaker is flushing
    if (pendingEventsRef.current.length > 0 || isFlushingRef.current) {
      return;
    }
    try {
      const res = await axios.get<{
        elements: SmartBoardElement[];
      }>("/api/meeting/board", {
        params: { roomId, callId: streamCallId, _t: Date.now() },
      });
      if (Array.isArray(res.data.elements)) {
        // Re-check after network await so a stroke drawn mid-fetch is never lost
        if (pendingEventsRef.current.length > 0 || isFlushingRef.current) {
          const serverIds = new Set(res.data.elements.map((e) => e.id));
          const localUnsaved = elementsRef.current.filter((e) => !serverIds.has(e.id));
          const merged = [...res.data.elements, ...localUnsaved];
          elementsRef.current = merged;
          setElements(merged);
          const derivedSlides = computeMaxSlideCount(merged);
          if (derivedSlides > totalSlidesRef.current) {
            totalSlidesRef.current = derivedSlides;
            setTotalSlides(derivedSlides);
          }
        } else {
          elementsRef.current = res.data.elements;
          setElements(res.data.elements);
          const derivedSlides = computeMaxSlideCount(res.data.elements);
          if (derivedSlides > totalSlidesRef.current) {
            totalSlidesRef.current = derivedSlides;
            setTotalSlides(derivedSlides);
          }
        }
      }
    } catch {
      // Board may not exist yet on initial call boot
    } finally {
      setIsLoaded(true);
    }
  }, [roomId, streamCallId]);

  useEffect(() => {
    void fetchLatestBoard();
  }, [fetchLatestBoard]);

  // Flush queued timeline events + authoritative elements array to Prisma
  const flushToServer = useCallback(
    async (explicitElements?: SmartBoardElement[], thumbnailDataUrl?: string) => {
      if (!roomId || !streamCallId) return;
      const eventsBatch = pendingEventsRef.current.splice(0, 50);
      const snapshot = explicitElements ?? elementsRef.current;

      isFlushingRef.current = true;
      setIsSaving(true);
      try {
        await axios.post("/api/meeting/board", {
          roomId,
          streamCallId,
          elements: snapshot,
          events: eventsBatch,
          durationMs: computeOffsetMs(),
          ...(thumbnailDataUrl ? { thumbnailDataUrl } : {}),
        });
      } catch {
        if (eventsBatch.length > 0) {
          pendingEventsRef.current = [...eventsBatch, ...pendingEventsRef.current].slice(-200);
        }
      } finally {
        isFlushingRef.current = false;
        setIsSaving(false);
      }
    },
    [computeOffsetMs, roomId, streamCallId]
  );

  const scheduleFlush = useCallback(
    (delayMs = 850) => {
      if (flushTimerRef.current) {
        window.clearTimeout(flushTimerRef.current);
      }
      flushTimerRef.current = window.setTimeout(() => {
        flushTimerRef.current = null;
        void flushToServer();
      }, delayMs);
    },
    [flushToServer]
  );

  useEffect(() => {
    return () => {
      if (flushTimerRef.current) {
        window.clearTimeout(flushTimerRef.current);
      }
      if (pendingEventsRef.current.length > 0) {
        void flushToServer();
      }
    };
  }, [flushToServer]);

  const queueTimelineEvent = useCallback(
    (eventType: BoardTimelineEventType, payload: Record<string, unknown>) => {
      pendingEventsRef.current.push({
        offsetMs: computeOffsetMs(),
        actorId: localUserId || null,
        actorName: localUserName || "Speaker",
        eventType,
        payload,
      });
    },
    [computeOffsetMs, localUserId, localUserName]
  );

  // Listen for real-time board updates, slide changes, and laser trails from the active Pointer holder
  useEffect(() => {
    if (!call) return;

    const unsub = call.on("custom", (event: any) => {
      const payload = event?.custom;
      if (!payload || typeof payload !== "object") return;
      if (payload.senderId && payload.senderId === localUserId) return;

      switch (payload.type) {
        case "confo.board.element_add": {
          const el = payload.element as SmartBoardElement | undefined;
          if (!el?.id) return;
          setElements((prev) => {
            if (prev.some((x) => x.id === el.id)) return prev;
            const next = [...prev, el];
            elementsRef.current = next;
            return next;
          });
          const elSlide = typeof el.slideIndex === "number" ? el.slideIndex : 0;
          if (elSlide + 1 > totalSlidesRef.current) {
            totalSlidesRef.current = elSlide + 1;
            setTotalSlides(elSlide + 1);
          }
          break;
        }
        case "confo.board.element_update": {
          const el = payload.element as SmartBoardElement | undefined;
          if (!el?.id) return;
          setElements((prev) => {
            const exists = prev.some((x) => x.id === el.id);
            const next = exists
              ? prev.map((x) => (x.id === el.id ? el : x))
              : [...prev, el];
            elementsRef.current = next;
            return next;
          });
          break;
        }
        case "confo.board.element_delete": {
          const elementId = String(payload.elementId || "");
          if (!elementId) return;
          setElements((prev) => {
            const next = prev.filter((x) => x.id !== elementId);
            elementsRef.current = next;
            return next;
          });
          break;
        }
        case "confo.board.clear": {
          const targetSlide =
            typeof payload.slideIndex === "number" ? payload.slideIndex : null;
          if (targetSlide === null) {
            elementsRef.current = [];
            setElements([]);
          } else {
            setElements((prev) => {
              const next = prev.filter((x) => (x.slideIndex ?? 0) !== targetSlide);
              elementsRef.current = next;
              return next;
            });
          }
          break;
        }
        case "confo.board.slide_change": {
          const incomingSlide =
            typeof payload.slideIndex === "number" && payload.slideIndex >= 0
              ? payload.slideIndex
              : 0;
          const incomingTotal =
            typeof payload.totalSlides === "number" && payload.totalSlides >= 1
              ? Math.max(payload.totalSlides, incomingSlide + 1)
              : Math.max(totalSlidesRef.current, incomingSlide + 1);
          totalSlidesRef.current = incomingTotal;
          currentSlideRef.current = incomingSlide;
          setTotalSlides(incomingTotal);
          setCurrentSlideIndex(incomingSlide);
          break;
        }
        case "confo.board.request_slide_sync": {
          if (canEditBoard) {
            void call
              .sendCustomEvent({
                type: "confo.board.slide_change",
                senderId: localUserId,
                slideIndex: currentSlideRef.current,
                totalSlides: totalSlidesRef.current,
              })
              .catch(() => undefined);
          }
          break;
        }
        case "confo.board.pull_latest": {
          void fetchLatestBoard();
          break;
        }
        case "confo.board.laser": {
          const trail = payload.trail as LaserTrailPayload | undefined;
          if (!trail?.strokeId || !trail.cursor) return;
          const stamped: LaserTrailPayload = { ...trail, timestamp: Date.now() };
          setRemoteLasers((prev) => {
            const others = prev.filter((t) => t.strokeId !== stamped.strokeId);
            return [...others, stamped];
          });
          break;
        }
        default:
          break;
      }
    });

    // Ask active speaker for current slide index on join
    if (localUserId) {
      void call
        .sendCustomEvent({
          type: "confo.board.request_slide_sync",
          senderId: localUserId,
        })
        .catch(() => undefined);
    }

    return () => {
      unsub();
    };
  }, [call, canEditBoard, fetchLatestBoard, localUserId]);

  // Prune expired laser trails (> 650ms old)
  useEffect(() => {
    if (remoteLasers.length === 0) return;
    const timer = window.setInterval(() => {
      const cutoff = Date.now() - 650;
      setRemoteLasers((prev) => prev.filter((t) => t.timestamp >= cutoff));
    }, 160);
    return () => window.clearInterval(timer);
  }, [remoteLasers.length]);

  const broadcastOrPull = useCallback(
    async (customPayload: Record<string, unknown>, nextElements: SmartBoardElement[]) => {
      if (!call) {
        scheduleFlush(400);
        return;
      }
      const serialized = JSON.stringify(customPayload);
      if (serialized.length <= STREAM_CUSTOM_EVENT_MAX_BYTES) {
        void call.sendCustomEvent(customPayload).catch(() => undefined);
        scheduleFlush(850);
      } else {
        await flushToServer(nextElements);
        void call
          .sendCustomEvent({
            type: "confo.board.pull_latest",
            senderId: localUserId,
          })
          .catch(() => undefined);
      }
    },
    [call, flushToServer, localUserId, scheduleFlush]
  );

  const addElement = useCallback(
    async (
      element: SmartBoardElement,
      eventTypeOverride: BoardTimelineEventType = "ELEMENT_ADD"
    ) => {
      if (!canEditBoard) return;
      const stamped: SmartBoardElement = {
        ...element,
        slideIndex:
          typeof element.slideIndex === "number"
            ? element.slideIndex
            : currentSlideRef.current,
      };
      const next = [...elementsRef.current, stamped];
      elementsRef.current = next;
      setElements(next);

      queueTimelineEvent(eventTypeOverride, {
        element: stamped,
        slideIndex: stamped.slideIndex,
      });
      await broadcastOrPull(
        {
          type: "confo.board.element_add",
          senderId: localUserId,
          element: stamped,
        },
        next
      );
    },
    [broadcastOrPull, canEditBoard, localUserId, queueTimelineEvent]
  );

  const updateElement = useCallback(
    async (element: SmartBoardElement, commitToTimeline = true) => {
      if (!canEditBoard) return;
      const next = elementsRef.current.map((item) =>
        item.id === element.id ? element : item
      );
      elementsRef.current = next;
      setElements(next);

      if (commitToTimeline) {
        queueTimelineEvent("ELEMENT_UPDATE", {
          element,
          slideIndex: element.slideIndex ?? currentSlideRef.current,
        });
      }
      await broadcastOrPull(
        {
          type: "confo.board.element_update",
          senderId: localUserId,
          element,
        },
        next
      );
    },
    [broadcastOrPull, canEditBoard, localUserId, queueTimelineEvent]
  );

  const deleteElement = useCallback(
    (elementId: string) => {
      if (!canEditBoard) return;
      const next = elementsRef.current.filter((item) => item.id !== elementId);
      elementsRef.current = next;
      setElements(next);

      queueTimelineEvent("ELEMENT_DELETE", {
        elementId,
        slideIndex: currentSlideRef.current,
      });
      if (call) {
        void call
          .sendCustomEvent({
            type: "confo.board.element_delete",
            senderId: localUserId,
            elementId,
          })
          .catch(() => undefined);
      }
      scheduleFlush(700);
    },
    [call, canEditBoard, localUserId, queueTimelineEvent, scheduleFlush]
  );

  const undoLastElement = useCallback(() => {
    if (!canEditBoard) return;
    const activeSlide = currentSlideRef.current;
    const lastOnSlide = [...elementsRef.current]
      .reverse()
      .find((el) => (el.slideIndex ?? 0) === activeSlide);
    if (!lastOnSlide) return;
    deleteElement(lastOnSlide.id);
  }, [canEditBoard, deleteElement]);

  const clearCurrentSlide = useCallback(() => {
    if (!canEditBoard) return;
    const activeSlide = currentSlideRef.current;
    const next = elementsRef.current.filter((el) => (el.slideIndex ?? 0) !== activeSlide);
    elementsRef.current = next;
    setElements(next);

    queueTimelineEvent("BOARD_CLEAR", { slideIndex: activeSlide });
    if (call) {
      void call
        .sendCustomEvent({
          type: "confo.board.clear",
          senderId: localUserId,
          slideIndex: activeSlide,
        })
        .catch(() => undefined);
    }
    scheduleFlush(400);
  }, [call, canEditBoard, localUserId, queueTimelineEvent, scheduleFlush]);

  const goToSlide = useCallback(
    (targetIndex: number) => {
      if (!canEditBoard) return;
      const safeIndex = Math.max(0, Math.min(totalSlidesRef.current - 1, targetIndex));
      if (safeIndex === currentSlideRef.current) return;

      currentSlideRef.current = safeIndex;
      setCurrentSlideIndex(safeIndex);

      queueTimelineEvent("SLIDE_CHANGE", {
        slideIndex: safeIndex,
        totalSlides: totalSlidesRef.current,
      });

      if (call) {
        void call
          .sendCustomEvent({
            type: "confo.board.slide_change",
            senderId: localUserId,
            slideIndex: safeIndex,
            totalSlides: totalSlidesRef.current,
          })
          .catch(() => undefined);
      }
      scheduleFlush(600);
    },
    [call, canEditBoard, localUserId, queueTimelineEvent, scheduleFlush]
  );

  const addNewSlide = useCallback(() => {
    if (!canEditBoard) return;
    const nextTotal = totalSlidesRef.current + 1;
    const nextSlideIndex = nextTotal - 1;

    totalSlidesRef.current = nextTotal;
    currentSlideRef.current = nextSlideIndex;
    setTotalSlides(nextTotal);
    setCurrentSlideIndex(nextSlideIndex);

    queueTimelineEvent("SLIDE_CHANGE", {
      slideIndex: nextSlideIndex,
      totalSlides: nextTotal,
      createdNew: true,
    });

    if (call) {
      void call
        .sendCustomEvent({
          type: "confo.board.slide_change",
          senderId: localUserId,
          slideIndex: nextSlideIndex,
          totalSlides: nextTotal,
        })
        .catch(() => undefined);
    }
    scheduleFlush(600);
  }, [call, canEditBoard, localUserId, queueTimelineEvent, scheduleFlush]);

  const recordPointerPassEvent = useCallback(
    (newHolderId: string, newHolderName: string) => {
      queueTimelineEvent("POINTER_PASS", {
        pointerHolderId: newHolderId,
        pointerHolderName: newHolderName,
        slideIndex: currentSlideRef.current,
      });
      scheduleFlush(600);
    },
    [queueTimelineEvent, scheduleFlush]
  );

  const broadcastLaserPoints = useCallback(
    (strokeId: string, cursor: BoardPoint, points: BoardPoint[], color = "#f43f5e") => {
      if (!canEditBoard || !call) return;
      const now = Date.now();
      if (now - lastLaserSentAtRef.current < 40) return;
      lastLaserSentAtRef.current = now;

      const trail: LaserTrailPayload = {
        strokeId,
        slideIndex: currentSlideRef.current,
        authorId: localUserId,
        authorName: localUserName,
        color,
        cursor,
        points: points.slice(-22),
        timestamp: now,
      };
      void call
        .sendCustomEvent({
          type: "confo.board.laser",
          senderId: localUserId,
          trail,
        })
        .catch(() => undefined);
    },
    [call, canEditBoard, localUserId, localUserName]
  );

  return {
    elements,
    currentSlideIndex,
    totalSlides,
    remoteLasers,
    isLoaded,
    isSaving,
    addElement,
    updateElement,
    deleteElement,
    undoLastElement,
    clearBoard: clearCurrentSlide,
    goToSlide,
    addNewSlide,
    recordPointerPassEvent,
    broadcastLaserPoints,
    flushToServer,
    refreshBoard: fetchLatestBoard,
  };
}
