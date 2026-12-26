import { NextRequest, NextResponse } from "next/server";
import { currentProfile } from "@/lib/current-profile";
import { db } from "@/lib/db";
import { getRequestId, logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";
import type {
  BoardTimelineEventRecord,
   BoardTimelineEventType,
  MeetingBoardRecordingSummary,
  SmartBoardElement,
} from "@/types/smart-board";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
};

const VALID_EVENT_TYPES = new Set<BoardTimelineEventType>([
  "ELEMENT_ADD",
  "ELEMENT_UPDATE",
  "ELEMENT_DELETE",
  "BOARD_CLEAR",
  "POINTER_PASS",
  "SCREEN_FREEZE",
  "SLIDE_CHANGE",
]);

const MAX_ELEMENTS_COUNT = 600;
const MAX_EVENTS_PER_BATCH = 60;

const unauthorized = () =>
  NextResponse.json(
    { message: "Please log in first." },
    { status: 401, headers: NO_STORE_HEADERS }
  );

const forbidden = () =>
  NextResponse.json(
    { message: "You are not a member of this room." },
    { status: 403, headers: NO_STORE_HEADERS }
  );

function safeParseElements(json: string | null | undefined): SmartBoardElement[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as SmartBoardElement[]) : [];
  } catch {
    return [];
  }
}

function safeParsePayload(json: string | null | undefined): Record<string, unknown> {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function parseJsonBody(request: NextRequest): Promise<Record<string, unknown> | null> {
  try {
    const parsed = await request.json();
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const requestId = getRequestId(request.headers);
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();

    const roomId = (request.nextUrl.searchParams.get("roomId") || "").trim();
    const callId = (request.nextUrl.searchParams.get("callId") || "").trim();
    const scope = (request.nextUrl.searchParams.get("scope") || "").trim();
    const includeEvents = request.nextUrl.searchParams.get("includeEvents") === "1";

    if (!roomId) {
      return NextResponse.json(
        { message: "roomId is required." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const room = await db.room.findFirst({
      where: { id: roomId, user: { some: { id: profile.id } } },
      select: { id: true },
    });
    if (!room) return forbidden();

    // List all Smart Board recordings across meetings in this room (separate from Stream MP4 recordings)
    if (scope === "recordings") {
      const boards = await db.meetingBoard.findMany({
        where: {
          meeting: { roomId },
          OR: [{ eventCount: { gt: 0 } }, { NOT: { elementsJson: "[]" } }],
        },
        include: {
          meeting: {
            select: {
              id: true,
              streamCallId: true,
              title: true,
              startsAt: true,
              endedAt: true,
            },
          },
        },
        orderBy: { updatedAt: "desc" },
        take: 40,
      });

      const summaries: MeetingBoardRecordingSummary[] = boards
        .map((b) => {
          const elements = safeParseElements(b.elementsJson);
          return {
            boardId: b.id,
            meetingId: b.meeting.id,
            streamCallId: b.meeting.streamCallId,
            meetingTitle: b.meeting.title,
            startsAt: b.meeting.startsAt.toISOString(),
            endedAt: b.meeting.endedAt ? b.meeting.endedAt.toISOString() : null,
            durationMs: b.durationMs,
            eventCount: b.eventCount,
            elementCount: elements.length,
            thumbnailDataUrl: b.thumbnailDataUrl,
            updatedAt: b.updatedAt.toISOString(),
          };
        })
        .filter((s) => s.eventCount > 0 || s.elementCount > 0);

      return NextResponse.json({ boardRecordings: summaries }, { headers: NO_STORE_HEADERS });
    }

    if (!callId) {
      return NextResponse.json(
        { message: "callId is required." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const meeting = await db.meeting.findFirst({
      where: { roomId, streamCallId: callId },
      select: { id: true, streamCallId: true, title: true, startsAt: true, endedAt: true },
    });

    if (!meeting) {
      return NextResponse.json(
        { message: "Meeting not found in this room." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const board = await db.meetingBoard.findUnique({
      where: { meetingId: meeting.id },
      include: includeEvents
        ? {
            events: {
              orderBy: [{ offsetMs: "asc" }, { createdAt: "asc" }],
              take: 2500,
            },
          }
        : undefined,
    });

    if (!board) {
      return NextResponse.json(
        {
          board: null,
          elements: [],
          events: [],
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    const elements = safeParseElements(board.elementsJson);
    const rawEvents =
      includeEvents && "events" in board && Array.isArray(board.events) ? board.events : [];

    const events: BoardTimelineEventRecord[] = rawEvents.map((ev) => ({
      id: ev.id,
      offsetMs: ev.offsetMs,
      actorId: ev.actorId,
      actorName: ev.actorName,
      eventType: (VALID_EVENT_TYPES.has(ev.eventType as BoardTimelineEventType)
        ? ev.eventType
        : "ELEMENT_UPDATE") as BoardTimelineEventType,
      payload: safeParsePayload(ev.payloadJson),
      createdAt: ev.createdAt.toISOString(),
    }));

    return NextResponse.json(
      {
        board: {
          id: board.id,
          meetingId: board.meetingId,
          durationMs: board.durationMs,
          eventCount: board.eventCount,
          elementCount: elements.length,
          thumbnailDataUrl: board.thumbnailDataUrl,
          updatedAt: board.updatedAt.toISOString(),
        },
        elements,
        events,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    logger.error("meeting_board.get_failed", { requestId, operation: "BOARD_GET" }, error);
    return NextResponse.json(
      { message: "Could not load Smart Board data." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: NextRequest) {
  const requestId = getRequestId(request.headers);
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();

    const rate = await checkRateLimit(`board-sync:${profile.id}`, 120, 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Board sync rate limit reached. Slow down slightly." },
        {
          status: 429,
          headers: { ...NO_STORE_HEADERS, "Retry-After": String(rate.retryAfterSeconds) },
        }
      );
    }

    const body = await parseJsonBody(request);
    if (!body) {
      return NextResponse.json(
        { message: "Invalid JSON payload." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const roomId = typeof body.roomId === "string" ? body.roomId.trim() : "";
    const streamCallId = typeof body.streamCallId === "string" ? body.streamCallId.trim() : "";

    if (!roomId || !streamCallId) {
      return NextResponse.json(
        { message: "roomId and streamCallId are required." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const room = await db.room.findFirst({
      where: { id: roomId, user: { some: { id: profile.id } } },
      select: { id: true },
    });
    if (!room) return forbidden();

    const meeting = await db.meeting.findFirst({
      where: { roomId, streamCallId },
      select: { id: true, startsAt: true },
    });
    if (!meeting) {
      return NextResponse.json(
        { message: "Meeting not found in this room." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const hasElementsUpdate = Array.isArray(body.elements);
    const boundedElements = hasElementsUpdate
      ? (body.elements as SmartBoardElement[]).slice(-MAX_ELEMENTS_COUNT)
      : undefined;

    const thumbnailDataUrl =
      typeof body.thumbnailDataUrl === "string" &&
      body.thumbnailDataUrl.startsWith("data:image/") &&
      body.thumbnailDataUrl.length < 1_800_000
        ? body.thumbnailDataUrl
        : undefined;

    const rawEvents = Array.isArray(body.events)
      ? (body.events as Array<Record<string, unknown>>).slice(0, MAX_EVENTS_PER_BATCH)
      : [];

    const fallbackOffsetMs = Math.max(0, Date.now() - meeting.startsAt.getTime());
    const sanitizedEvents = rawEvents
      .map((item) => {
        const eventType =
          typeof item.eventType === "string" &&
          VALID_EVENT_TYPES.has(item.eventType as BoardTimelineEventType)
            ? (item.eventType as BoardTimelineEventType)
            : null;
        if (!eventType) return null;
        const offsetMs =
          typeof item.offsetMs === "number" && Number.isFinite(item.offsetMs) && item.offsetMs >= 0
            ? Math.round(item.offsetMs)
            : fallbackOffsetMs;
        const actorId = typeof item.actorId === "string" ? item.actorId : profile.id;
        const actorName =
          typeof item.actorName === "string"
            ? item.actorName.slice(0, 120)
            : profile.name || profile.email || "Participant";
        const payloadObj =
          item.payload && typeof item.payload === "object" ? item.payload : {};

        return {
          offsetMs,
          actorId,
          actorName,
          eventType,
          payloadJson: JSON.stringify(payloadObj),
        };
      })
      .filter((ev): ev is NonNullable<typeof ev> => ev !== null);

    const maxEventOffset = sanitizedEvents.reduce(
      (max, ev) => Math.max(max, ev.offsetMs),
      typeof body.durationMs === "number" && Number.isFinite(body.durationMs)
        ? Math.max(0, Math.round(body.durationMs))
        : 0
    );

    const existingBoard = await db.meetingBoard.findUnique({
      where: { meetingId: meeting.id },
      select: { id: true, durationMs: true, eventCount: true, elementsJson: true },
    });

    let boardId: string;
    let nextDurationMs: number;
    let nextEventCount: number;

    if (!existingBoard) {
      const created = await db.meetingBoard.create({
        data: {
          meetingId: meeting.id,
          elementsJson: JSON.stringify(boundedElements ?? []),
          thumbnailDataUrl: thumbnailDataUrl ?? null,
          durationMs: maxEventOffset,
          eventCount: sanitizedEvents.length,
          events:
            sanitizedEvents.length > 0
              ? {
                  create: sanitizedEvents,
                }
              : undefined,
        },
      });
      boardId = created.id;
      nextDurationMs = created.durationMs;
      nextEventCount = created.eventCount;
    } else {
      nextDurationMs = Math.max(existingBoard.durationMs, maxEventOffset);
      nextEventCount = existingBoard.eventCount + sanitizedEvents.length;

      await db.$transaction([
        db.meetingBoard.update({
          where: { id: existingBoard.id },
          data: {
            ...(boundedElements !== undefined
              ? { elementsJson: JSON.stringify(boundedElements) }
              : {}),
            ...(thumbnailDataUrl !== undefined ? { thumbnailDataUrl } : {}),
            durationMs: nextDurationMs,
            eventCount: nextEventCount,
          },
        }),
        ...(sanitizedEvents.length > 0
          ? [
              db.meetingBoardEvent.createMany({
                data: sanitizedEvents.map((ev) => ({
                  ...ev,
                  boardId: existingBoard.id,
                })),
              }),
            ]
          : []),
      ]);
      boardId = existingBoard.id;
    }

    return NextResponse.json(
      {
        ok: true,
        boardId,
        durationMs: nextDurationMs,
        eventCount: nextEventCount,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    logger.error("meeting_board.post_failed", { requestId, operation: "BOARD_POST" }, error);
    return NextResponse.json(
      { message: "Could not save Smart Board update." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
