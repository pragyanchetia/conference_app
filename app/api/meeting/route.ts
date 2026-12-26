import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { currentProfile } from "@/lib/current-profile";
import { db } from "@/lib/db";
import { getRequestId, logger } from "@/lib/logger";
import {
  STALE_UNENDED_MEETING_MS,
  isMeetingJoinable,
  normalizeIdempotencyKey,
} from "@/lib/meeting-lifecycle";
import { checkRateLimit } from "@/lib/rate-limit";
import { withRetry } from "@/lib/retry";
import { getStreamServerClient } from "@/lib/stream-server";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
};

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

const creatorSelect = {
  id: true,
  name: true,
  email: true,
  image: true,
} as const;

async function parseJsonBody(request: NextRequest): Promise<Record<string, unknown> | null> {
  try {
    const parsed = await request.json();
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function getAuthorizedRoomWithMembers(roomId: string, userId: string) {
  return db.room.findFirst({
    where: { id: roomId, user: { some: { id: userId } } },
    select: {
      id: true,
      name: true,
      admin: true,
      user: { select: creatorSelect },
    },
  });
}

function isAlreadyEndedStreamError(error: unknown): boolean {
  const msg = String((error as { message?: string })?.message ?? "").toLowerCase();
  const status = (error as { status?: number; statusCode?: number })?.status ??
    (error as { statusCode?: number })?.statusCode;
  return (
    status === 404 ||
    msg.includes("already ended") ||
    msg.includes("not found") ||
    msg.includes("call has ended")
  );
}

type RawParticipant = {
  user?: { id?: string; name?: string; image?: string };
  user_id?: string;
  joined_at?: string;
  left_at?: string;
};

type ParticipantSummary = {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
  joinedAt: string | null;
  leftAt: string | null;
};

export type RoomRecordingSummary = {
  meetingId: string;
  streamCallId: string;
  meetingTitle: string;
  filename: string;
  url: string;
  startTime: string | null;
  endTime: string | null;
};

async function loadMeetingDetails(meeting: {
  streamCallId: string;
  startsAt: Date;
  endedAt: Date | null;
}) {
  const participants = new Map<string, ParticipantSummary>();
  const recordings: {
    filename: string;
    url: string;
    startTime: string | null;
    endTime: string | null;
  }[] = [];

  const streamClient = getStreamServerClient();
  if (!streamClient) return { participants: [], recordings };

  const call = streamClient.video.call("default", meeting.streamCallId);

  try {
    const res: any = await withRetry(() => call.get(), { maxAttempts: 2, baseDelayMs: 150 });
    const raw = (res?.call?.session?.participants ?? []) as RawParticipant[];
    for (const p of raw) {
      const id = p.user?.id ?? p.user_id;
      if (!id) continue;
      const existing = participants.get(id);
      const joinedAt = p.joined_at ?? null;
      const leftAt = p.left_at ?? null;
      if (!existing) {
        participants.set(id, {
          id,
          name: p.user?.name ?? null,
          email: null,
          image: p.user?.image ?? null,
          joinedAt,
          leftAt,
        });
      } else {
        if (joinedAt && (!existing.joinedAt || joinedAt < existing.joinedAt))
          existing.joinedAt = joinedAt;
        if (leftAt && (!existing.leftAt || leftAt > existing.leftAt)) existing.leftAt = leftAt;
      }
    }
  } catch (error) {
    logger.warn(
      "meeting.detail_participants_failed",
      { streamCallId: meeting.streamCallId },
      error
    );
  }

  try {
    const res: any = await withRetry(() => call.listRecordings(), {
      maxAttempts: 2,
      baseDelayMs: 150,
    });
    for (const r of (res?.recordings ?? []) as any[]) {
      if (!r?.url) continue;
      recordings.push({
        filename: r.filename || "Recording",
        url: r.url,
        startTime: r.start_time ? String(r.start_time) : null,
        endTime: r.end_time ? String(r.end_time) : null,
      });
    }
  } catch (error) {
    logger.warn("meeting.detail_recordings_failed", { streamCallId: meeting.streamCallId }, error);
  }

  if (participants.size > 0) {
    const users = await db.user.findMany({
      where: { id: { in: Array.from(participants.keys()) } },
      select: creatorSelect,
    });
    for (const u of users) {
      const entry = participants.get(u.id);
      if (entry) {
        entry.name = u.name || entry.name;
        entry.email = u.email;
        entry.image = u.image || entry.image;
      }
    }
  }

  return { participants: Array.from(participants.values()), recordings };
}

async function loadRoomRecordings(roomId: string): Promise<RoomRecordingSummary[]> {
  const streamClient = getStreamServerClient();
  if (!streamClient) return [];

  const candidateMeetings = await db.meeting.findMany({
    where: {
      roomId,
      startsAt: { lte: new Date() },
    },
    select: {
      id: true,
      streamCallId: true,
      title: true,
    },
    orderBy: { startsAt: "desc" },
    take: 30,
  });

  const recordings: RoomRecordingSummary[] = [];
  const chunkSize = 5;

  for (let i = 0; i < candidateMeetings.length; i += chunkSize) {
    const chunk = candidateMeetings.slice(i, i + chunkSize);
    const chunkResults = await Promise.all(
      chunk.map(async (m) => {
        try {
          const res: any = await withRetry(
            () => streamClient.video.call("default", m.streamCallId).listRecordings(),
            { maxAttempts: 2, baseDelayMs: 150 }
          );
          const list = (res?.recordings ?? []) as any[];
          return list
            .filter((r) => Boolean(r?.url))
            .map(
              (r): RoomRecordingSummary => ({
                meetingId: m.id,
                streamCallId: m.streamCallId,
                meetingTitle: m.title,
                filename: r.filename || m.title || "Meeting recording",
                url: String(r.url),
                startTime: r.start_time ? String(r.start_time) : null,
                endTime: r.end_time ? String(r.end_time) : null,
              })
            );
        } catch (error) {
          logger.warn(
            "meeting.room_recordings_chunk_failed",
            { roomId, streamCallId: m.streamCallId },
            error
          );
          return [];
        }
      })
    );
    recordings.push(...chunkResults.flat());
  }

  return recordings;
}

export async function GET(request: NextRequest) {
  const requestId = getRequestId(request.headers);
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();

    const scope = request.nextUrl.searchParams.get("scope") || "";
    const now = new Date();
    const staleCutoff = new Date(now.getTime() - STALE_UNENDED_MEETING_MS);

    if (scope === "active") {
      const activeMeetings = await db.meeting.findMany({
        where: {
          endedAt: null,
          status: { in: ["SCHEDULED", "LIVE"] },
          startsAt: { lte: now, gte: staleCutoff },
          room: { user: { some: { id: profile.id } } },
        },
        include: {
          createdBy: { select: creatorSelect },
          room: { select: { id: true, name: true } },
        },
        orderBy: { startsAt: "desc" },
        take: 30,
      });
      return NextResponse.json(
        { meetings: activeMeetings, serverTimestamp: now.getTime() },
        { headers: NO_STORE_HEADERS }
      );
    }

    const roomId = request.nextUrl.searchParams.get("roomId") || "";
    const callId = request.nextUrl.searchParams.get("callId") || "";
    const wantsDetail = request.nextUrl.searchParams.get("detail") === "1";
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

    // Authorized server-side recordings endpoint (#23)
    if (scope === "recordings") {
      const recordings = await loadRoomRecordings(roomId);
      return NextResponse.json({ recordings }, { headers: NO_STORE_HEADERS });
    }

    // Self-healing reconciliation: close abandoned unended calls older than 12 hours (#38)
    await db.meeting
      .updateMany({
        where: {
          roomId,
          endedAt: null,
          startsAt: { lt: staleCutoff },
        },
        data: {
          endedAt: now,
          status: "ENDED",
        },
      })
      .catch(() => undefined);

    if (callId) {
      const meeting = await db.meeting.findFirst({
        where: { roomId, streamCallId: callId },
        include: { createdBy: { select: creatorSelect } },
      });
      if (!meeting) {
        return NextResponse.json(
          { message: "Meeting not found in this room." },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }

      const joinable = isMeetingJoinable(meeting, now.getTime());
      if (!wantsDetail) {
        return NextResponse.json(
          { meeting, joinable, serverTimestamp: now.getTime() },
          { headers: NO_STORE_HEADERS }
        );
      }

      const { participants, recordings } = await loadMeetingDetails(meeting);
      return NextResponse.json(
        { meeting, joinable, participants, recordings },
        { headers: NO_STORE_HEADERS }
      );
    }

    const meetings = await db.meeting.findMany({
      where: { roomId },
      include: { createdBy: { select: creatorSelect } },
      orderBy: { startsAt: "desc" },
      take: 100,
    });
    return NextResponse.json(
      { meetings, serverTimestamp: now.getTime() },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    logger.error("meeting.get_failed", { requestId, operation: "MEETING_GET" }, error);
    return NextResponse.json(
      { message: "Could not load meetings." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: NextRequest) {
  const requestId = getRequestId(request.headers);
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();

    const rate = await checkRateLimit(`meeting-create:${profile.id}`, 15, 5 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Too many meetings created recently. Please wait a moment." },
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
    const instant = Boolean(body.instant);
    const rawDescription = typeof body.description === "string" ? body.description.trim() : "";
    const headerIdempotencyKey = request.headers.get("idempotency-key");
    const rawIdempotencyKey = body.idempotencyKey ?? headerIdempotencyKey;

    if (!roomId) {
      return NextResponse.json(
        { message: "roomId is required." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (rawDescription.length > 500) {
      return NextResponse.json(
        { message: "Description must be 500 characters or less." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const room = await getAuthorizedRoomWithMembers(roomId, profile.id);
    if (!room) return forbidden();

    const scopedIdempotencyKey = normalizeIdempotencyKey(profile.id, room.id, rawIdempotencyKey);
    if (scopedIdempotencyKey) {
      const existing = await db.meeting.findUnique({
        where: { idempotencyKey: scopedIdempotencyKey },
        include: { createdBy: { select: creatorSelect } },
      });
      if (existing) {
        return NextResponse.json(
          { meeting: existing, deduplicated: true },
          { status: 200, headers: NO_STORE_HEADERS }
        );
      }
    }

    const streamClient = getStreamServerClient();
    if (!streamClient) {
      return NextResponse.json(
        { message: "Stream Video server credentials are not configured." },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }

    let startsAt = new Date();
    if (!instant && typeof body.startsAt === "string") {
      const parsed = new Date(body.startsAt);
      if (Number.isNaN(parsed.getTime())) {
        return NextResponse.json(
          { message: "Invalid meeting start date/time." },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      if (parsed.getTime() < Date.now() - 60_000) {
        return NextResponse.json(
          { message: "Choose a meeting time in the future." },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      startsAt = parsed;
    }

    const streamCallId = crypto.randomUUID();
    const title = rawDescription
      ? rawDescription.slice(0, 100)
      : instant
      ? "Instant Meeting"
      : "Scheduled Meeting";
    const hostName = profile.name || profile.email || "Team member";
    const initialStatus = instant ? "LIVE" : "SCHEDULED";

    // Step 1: Persist authoritative MySQL record FIRST so Stream notifications never reference an unrecorded call (#1)
    let meeting;
    try {
      meeting = await db.meeting.create({
        data: {
          streamCallId,
          idempotencyKey: scopedIdempotencyKey,
          roomId: room.id,
          createdById: profile.id,
          title,
          description: rawDescription || title,
          status: initialStatus,
          startsAt,
        },
        include: { createdBy: { select: creatorSelect } },
      });
    } catch (dbError) {
      if (
        scopedIdempotencyKey &&
        dbError instanceof Prisma.PrismaClientKnownRequestError &&
        dbError.code === "P2002"
      ) {
        const concurrent = await db.meeting.findUnique({
          where: { idempotencyKey: scopedIdempotencyKey },
          include: { createdBy: { select: creatorSelect } },
        });
        if (concurrent) {
          return NextResponse.json(
            { meeting: concurrent, deduplicated: true },
            { status: 200, headers: NO_STORE_HEADERS }
          );
        }
      }
      throw dbError;
    }

    // Step 2: Provision Stream call with bounded retries; roll back MySQL row if Stream provisioning fails (#1, #36)
    try {
      const batchSize = 50;
      for (let i = 0; i < room.user.length; i += batchSize) {
        const slice = room.user.slice(i, i + batchSize);
        await withRetry(
          () =>
            streamClient.upsertUsers({
              users: Object.fromEntries(
                slice.map((u) => [
                  u.id,
                  {
                    id: u.id,
                    name: u.name || u.email || u.id,
                    image: u.image || undefined,
                  },
                ])
              ),
            }),
          { maxAttempts: 2, baseDelayMs: 150 }
        );
      }

      const call = streamClient.video.call("default", streamCallId);
      await withRetry(
        () =>
          call.getOrCreate({
            notify: true,
            data: {
              created_by_id: profile.id,
              starts_at: startsAt.toISOString(),
              members: room.user.map((u) => ({
                user_id: u.id,
                role: u.id === room.admin || u.id === profile.id ? "admin" : "user",
              })),
              custom: {
                roomId: room.id,
                roomName: room.name,
                description: title,
                instant,
                createdById: profile.id,
                createdByName: hostName,
                floorState: {
                  pointerHolderId: profile.id,
                  pointerHolderName: hostName,
                  allowedMicUserIds: [],
                  openFloor: false,
                  handRaiseQueue: [],
                  updatedAt: Date.now(),
                },
              },
            },
          }),
        { maxAttempts: 3, baseDelayMs: 200 }
      );
    } catch (streamError) {
      logger.error(
        "meeting.stream_provision_failed_rolling_back",
        {
          requestId,
          userId: profile.id,
          roomId: room.id,
          meetingId: meeting.id,
          streamCallId,
        },
        streamError
      );

      // Compensating cleanup: remove DB row and ensure partial Stream call is closed
      await Promise.allSettled([
        db.meeting.delete({ where: { id: meeting.id } }),
        streamClient.video.call("default", streamCallId).endCall(),
      ]);

      return NextResponse.json(
        { message: "Video service could not initialize the call. Please try again." },
        { status: 502, headers: NO_STORE_HEADERS }
      );
    }

    logger.info("meeting.created", {
      requestId,
      userId: profile.id,
      roomId: room.id,
      meetingId: meeting.id,
      streamCallId,
    });

    return NextResponse.json({ meeting }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (error) {
    logger.error("meeting.post_failed", { requestId, operation: "MEETING_POST" }, error);
    return NextResponse.json(
      { message: "Could not create the meeting." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const requestId = getRequestId(request.headers);
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();

    const body = await parseJsonBody(request);
    if (!body) {
      return NextResponse.json(
        { message: "Invalid JSON payload." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const roomId = typeof body.roomId === "string" ? body.roomId.trim() : "";
    const streamCallId = typeof body.streamCallId === "string" ? body.streamCallId.trim() : "";
    const action = typeof body.action === "string" ? body.action.trim() : "end";

    if (!roomId || !streamCallId) {
      return NextResponse.json(
        { message: "roomId and streamCallId are required." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const room = await db.room.findFirst({
      where: { id: roomId, user: { some: { id: profile.id } } },
      select: { id: true, admin: true },
    });
    if (!room) return forbidden();

    const meeting = await db.meeting.findFirst({
      where: { roomId, streamCallId },
      include: { createdBy: { select: creatorSelect } },
    });
    if (!meeting) {
      return NextResponse.json(
        { message: "Meeting not found." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    // State transition: SCHEDULED -> LIVE when a room member joins a scheduled call (#17)
    if (action === "activate") {
      if (meeting.endedAt || meeting.status === "ENDED" || meeting.status === "CANCELLED") {
        return NextResponse.json(
          { message: "Cannot activate a meeting that has already ended." },
          { status: 409, headers: NO_STORE_HEADERS }
        );
      }
      await db.meeting.updateMany({
        where: { id: meeting.id, endedAt: null, status: "SCHEDULED" },
        data: { status: "LIVE" },
      });
      const refreshed = await db.meeting.findUnique({
        where: { id: meeting.id },
        include: { createdBy: { select: creatorSelect } },
      });
      return NextResponse.json({ meeting: refreshed }, { headers: NO_STORE_HEADERS });
    }

    // Default action: "end" (#2, #5, #17, #20)
    if (meeting.createdById !== profile.id && room.admin !== profile.id) {
      return NextResponse.json(
        { message: "Only the meeting host or room admin can end this meeting." },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    // Atomic conditional transition prevents race conditions on simultaneous end requests (#5)
    const endedNow = new Date();
    const nextStatus =
      meeting.status === "SCHEDULED" && meeting.startsAt.getTime() > endedNow.getTime()
        ? "CANCELLED"
        : "ENDED";

    const transition = await db.meeting.updateMany({
      where: { id: meeting.id, endedAt: null },
      data: {
        endedAt: endedNow,
        status: nextStatus,
      },
    });

    const updated = await db.meeting.findUnique({
      where: { id: meeting.id },
      include: { createdBy: { select: creatorSelect } },
    });

    // Reconcile Stream call termination with exponential backoff retries (#2, #36)
    let streamEndSynced = true;
    const streamClient = getStreamServerClient();
    if (streamClient) {
      try {
        await withRetry(
          () => streamClient.video.call("default", streamCallId).endCall(),
          { maxAttempts: 3, baseDelayMs: 200 }
        );
      } catch (err) {
        if (!isAlreadyEndedStreamError(err)) {
          streamEndSynced = false;
          logger.error(
            "meeting.stream_end_reconcile_failed",
            { requestId, userId: profile.id, roomId, streamCallId },
            err
          );
        }
      }
    }

    logger.info("meeting.ended", {
      requestId,
      userId: profile.id,
      roomId,
      meetingId: meeting.id,
      streamCallId,
      atomicWinner: transition.count === 1,
      streamEndSynced,
    });

    return NextResponse.json(
      {
        meeting: updated,
        alreadyEnded: transition.count === 0,
        streamEndSynced,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    logger.error("meeting.patch_failed", { requestId, operation: "MEETING_PATCH" }, error);
    return NextResponse.json(
      { message: "Could not update meeting state." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
