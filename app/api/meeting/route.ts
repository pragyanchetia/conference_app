import { NextRequest, NextResponse } from "next/server";
import { currentProfile } from "@/lib/current-profile";
import { db } from "@/lib/db";
import { getStreamServerClient } from "@/lib/stream-server";

const unauthorized = () => NextResponse.json({ message: "Please log in first." }, { status: 401 });
const forbidden = () => NextResponse.json({ message: "You are not a member of this room." }, { status: 403 });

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
      user: { select: { id: true, name: true, email: true, image: true } },
    },
  });
}

export async function GET(request: NextRequest) {
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();

    const roomId = request.nextUrl.searchParams.get("roomId") || "";
    const callId = request.nextUrl.searchParams.get("callId") || "";
    if (!roomId) return NextResponse.json({ message: "roomId is required." }, { status: 400 });

    const room = await db.room.findFirst({
      where: { id: roomId, user: { some: { id: profile.id } } },
      select: { id: true },
    });
    if (!room) return forbidden();

    if (callId) {
      const meeting = await db.meeting.findFirst({
        where: { roomId, streamCallId: callId },
      });
      if (!meeting) {
        return NextResponse.json({ message: "Meeting not found in this room." }, { status: 404 });
      }
      return NextResponse.json({ meeting });
    }

    const meetings = await db.meeting.findMany({
      where: { roomId, isPersonal: false },
      orderBy: { startsAt: "desc" },
      take: 100,
    });
    return NextResponse.json({ meetings });
  } catch (error) {
    console.error("[MEETING_GET]", error);
    return NextResponse.json({ message: "Could not load meetings." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();

    const body = await parseJsonBody(request);
    if (!body) return NextResponse.json({ message: "Invalid JSON payload." }, { status: 400 });

    const roomId = typeof body.roomId === "string" ? body.roomId.trim() : "";
    const instant = Boolean(body.instant);
    const isPersonal = Boolean(body.isPersonal);
    const rawDescription = typeof body.description === "string" ? body.description.trim() : "";

    if (!roomId) return NextResponse.json({ message: "roomId is required." }, { status: 400 });
    if (rawDescription.length > 500) {
      return NextResponse.json({ message: "Description must be 500 characters or less." }, { status: 400 });
    }

    const room = await getAuthorizedRoomWithMembers(roomId, profile.id);
    if (!room) return forbidden();

    const streamClient = getStreamServerClient();
    if (!streamClient) {
      return NextResponse.json(
        { message: "Stream Video server credentials are not configured." },
        { status: 503 }
      );
    }

    // Parse start time
    let startsAt = new Date();
    if (!instant && !isPersonal && typeof body.startsAt === "string") {
      const parsed = new Date(body.startsAt);
      if (Number.isNaN(parsed.getTime())) {
        return NextResponse.json({ message: "Invalid meeting start date/time." }, { status: 400 });
      }
      if (parsed.getTime() < Date.now() - 60_000) {
        return NextResponse.json({ message: "Choose a meeting time in the future." }, { status: 400 });
      }
      startsAt = parsed;
    }

    // Upsert room users in Stream so member assignment succeeds cleanly
    await streamClient.upsertUsers({
      users: Object.fromEntries(
        room.user.map((u) => [
          u.id,
          {
            id: u.id,
            name: u.name || u.email || u.id,
            image: u.image || undefined,
          },
        ])
      ),
    });

    const streamCallId = isPersonal ? `personal-${room.id}` : crypto.randomUUID();
    const title = isPersonal
      ? `${room.name} — Always-On Room`
      : rawDescription
      ? rawDescription.slice(0, 100)
      : instant
      ? "Instant Meeting"
      : "Scheduled Meeting";

    const call = streamClient.video.call("default", streamCallId);
    await call.getOrCreate({
      data: {
        created_by_id: profile.id,
        starts_at: startsAt.toISOString(),
        members: room.user.map((u) => ({
          user_id: u.id,
          role: u.id === room.admin || u.id === profile.id ? "admin" : "user",
        })),
        custom: {
          roomId: room.id,
          description: title,
          isPersonal,
        },
      },
    });

    const meeting = await db.meeting.upsert({
      where: { streamCallId },
      update: {
        title,
        description: rawDescription || title,
        ...(isPersonal ? { endedAt: null } : {}),
      },
      create: {
        streamCallId,
        roomId: room.id,
        createdById: profile.id,
        title,
        description: rawDescription || title,
        startsAt,
        isPersonal,
      },
    });

    return NextResponse.json({ meeting }, { status: 201 });
  } catch (error) {
    console.error("[MEETING_POST]", error);
    return NextResponse.json({ message: "Could not create the meeting." }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();

    const body = await parseJsonBody(request);
    if (!body) return NextResponse.json({ message: "Invalid JSON payload." }, { status: 400 });

    const roomId = typeof body.roomId === "string" ? body.roomId.trim() : "";
    const streamCallId = typeof body.streamCallId === "string" ? body.streamCallId.trim() : "";
    if (!roomId || !streamCallId) {
      return NextResponse.json({ message: "roomId and streamCallId are required." }, { status: 400 });
    }

    const room = await db.room.findFirst({
      where: { id: roomId, user: { some: { id: profile.id } } },
      select: { id: true, admin: true },
    });
    if (!room) return forbidden();

    const meeting = await db.meeting.findFirst({
      where: { roomId, streamCallId },
    });
    if (!meeting) return NextResponse.json({ message: "Meeting not found." }, { status: 404 });

    if (meeting.createdById !== profile.id && room.admin !== profile.id) {
      return NextResponse.json({ message: "Only the meeting host or room admin can end this meeting." }, { status: 403 });
    }

    const updated = await db.meeting.update({
      where: { id: meeting.id },
      data: { endedAt: new Date() },
    });
    return NextResponse.json({ meeting: updated });
  } catch (error) {
    console.error("[MEETING_PATCH]", error);
    return NextResponse.json({ message: "Could not update meeting state." }, { status: 500 });
  }
}
