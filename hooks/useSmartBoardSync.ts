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
  const [remoteLasers, setRemoteLasers] = useState<LaserTrailPayload[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const elementsRef = useRef<SmartBoardElement[]>([]);
  const pendingEventsRef = useRef<BoardTimelineEventInput[]>([]);
  const flushTimerRef = useRef<number | null>(null);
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

  const computeOffsetMs = useCallback(() => {
    return Math.max(0, Date.now() - sessionOriginMsRef.current);
  }, []);

  const fetchLatestBoard = useCallback(async () => {
    if (!roomId || !streamCallId) return;
    try {
      const res = await axios.get<{
        elements: SmartBoardElement[];
      }>("/api/meeting/board", {
        params: { roomId, callId: streamCallId, _t: Date.now() },
      });
      if (Array.isArray(res.data.elements)) {
        setElements(res.data.elements);
        elementsRef.current = res.data.elements;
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
        // Re-queue events if network hiccupped
        if (eventsBatch.length > 0) {
          pendingEventsRef.current = [...eventsBatch, ...pendingEventsRef.current].slice(-200);
        }
      } finally {
        setIsSaving(false);
      }
    },
    [computeOffsetMs, roomId, streamCallId]
  );

  const scheduleFlush = useCallback(
    (delayMs = 900) => {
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

  // Flush remaining events on unmount so no board recording step is lost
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

  // Listen for real-time board updates and laser trails from the active Pointer holder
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
          setElements([]);
          elementsRef.current = [];
          break;
        }
        case "confo.board.pull_latest": {
          void fetchLatestBoard();
          break;
        }
        case "confo.board.laser": {
          const trail = payload.trail as LaserTrailPayload | undefined;
          if (!trail?.strokeId || !Array.isArray(trail.points)) return;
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

    return () => {
      unsub();
    };
  }, [call, fetchLatestBoard, localUserId]);

  // Prune expired laser trails (> 750ms old)
  useEffect(() => {
    if (remoteLasers.length === 0) return;
    const timer = window.setInterval(() => {
      const cutoff = Date.now() - 750;
      setRemoteLasers((prev) => prev.filter((t) => t.timestamp >= cutoff));
    }, 200);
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
        scheduleFlush(900);
      } else {
        // Large payload (screenshot or frozen screen-share frame): persist immediately & notify peers to pull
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
      const next = [...elementsRef.current, element];
      setElements(next);
      elementsRef.current = next;

      queueTimelineEvent(eventTypeOverride, { element });
      await broadcastOrPull(
        {
          type: "confo.board.element_add",
          senderId: localUserId,
          element,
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
      setElements(next);
      elementsRef.current = next;

      if (commitToTimeline) {
        queueTimelineEvent("ELEMENT_UPDATE", { element });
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
      setElements(next);
      elementsRef.current = next;

      queueTimelineEvent("ELEMENT_DELETE", { elementId });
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
    if (!canEditBoard || elementsRef.current.length === 0) return;
    const last = elementsRef.current[elementsRef.current.length - 1];
    deleteElement(last.id);
  }, [canEditBoard, deleteElement]);

  const clearBoard = useCallback(() => {
    if (!canEditBoard) return;
    setElements([]);
    elementsRef.current = [];
    queueTimelineEvent("BOARD_CLEAR", {});
    if (call) {
      void call
        .sendCustomEvent({
          type: "confo.board.clear",
          senderId: localUserId,
        })
        .catch(() => undefined);
    }
    scheduleFlush(400);
  }, [call, canEditBoard, localUserId, queueTimelineEvent, scheduleFlush]);

  const recordPointerPassEvent = useCallback(
    (newHolderId: string, newHolderName: string) => {
      queueTimelineEvent("POINTER_PASS", {
        pointerHolderId: newHolderId,
        pointerHolderName: newHolderName,
      });
      scheduleFlush(600);
    },
    [queueTimelineEvent, scheduleFlush]
  );

  const broadcastLaserPoints = useCallback(
    (strokeId: string, points: BoardPoint[], color = "#f43f5e") => {
      if (!canEditBoard || !call) return;
      const now = Date.now();
      if (now - lastLaserSentAtRef.current < 45) return;
      lastLaserSentAtRef.current = now;

      const trail: LaserTrailPayload = {
        strokeId,
        authorId: localUserId,
        authorName: localUserName,
        color,
        points: points.slice(-24),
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
    remoteLasers,
    isLoaded,
    isSaving,
    addElement,
    updateElement,
    deleteElement,
    undoLastElement,
    clearBoard,
    recordPointerPassEvent,
    broadcastLaserPoints,
    flushToServer,
    refreshBoard: fetchLatestBoard,
  };
}
