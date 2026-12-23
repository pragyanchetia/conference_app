import { currentProfile } from "@/lib/current-profile";
import { db } from "@/lib/db";
import { getStreamServerClient } from "@/lib/stream-server";
import { NextRequest, NextResponse } from "next/server";

const unauthorized = () => NextResponse.json({ message: "Please log in first." }, { status: 401 });
const forbidden = () => NextResponse.json({ message: "Only this room's admin can manage members." }, { status: 403 });

async function parseJsonBody(request: NextRequest): Promise<Record<string, unknown> | null> {
  try {
    const parsed = await request.json();
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function getMemberRoom(roomId: string, userId: string) {
  return db.room.findFirst({
    where: { id: roomId, user: { some: { id: userId } } },
    select: { id: true, admin: true },
  });
}

export async function GET(request: NextRequest) {
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();
    const id = request.nextUrl.searchParams.get("id");
    if (!id) return NextResponse.json({ message: "Room ID is required." }, { status: 400 });

    const room = await getMemberRoom(id, profile.id);
    if (!room) return NextResponse.json({ message: "Room not found." }, { status: 404 });

    const members = await db.user.findMany({
      where: { room: { some: { id } } },
      select: { id: true, name: true, email: true, image: true },
      orderBy: { name: "asc" },
    });
    return NextResponse.json({ members, adminId: room.admin });
  } catch (error) {
    console.error("[MEMBER_GET]", error);
    return NextResponse.json({ message: "Could not load room members." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();

    let roomId = request.nextUrl.searchParams.get("id") || "";
    let userId = request.nextUrl.searchParams.get("userId") || "";

    if (!roomId || !userId) {
      const body = await parseJsonBody(request);
      if (body) {
        roomId = roomId || (typeof body.id === "string" ? body.id : "");
        userId = userId || (typeof body.userId === "string" ? body.userId : "");
      }
    }

    if (!roomId || !userId) {
      return NextResponse.json({ message: "Room ID and member ID are required." }, { status: 400 });
    }

    const room = await getMemberRoom(roomId, profile.id);
    if (!room) return NextResponse.json({ message: "Room not found." }, { status: 404 });

    const isSelfLeave = userId === profile.id;
    const isAdmin = room.admin === profile.id;

    if (!isSelfLeave && !isAdmin) return forbidden();

    if (room.admin === userId) {
      return NextResponse.json(
        { message: "Transfer admin access to another member (or delete the room) before leaving." },
        { status: 400 }
      );
    }

    const target = await getMemberRoom(roomId, userId);
    if (!target) return NextResponse.json({ message: "Member not found in this room." }, { status: 404 });

    // Disconnect member; if an admin kicked them, rotate inviteCode automatically so they cannot rejoin with an old link!
    const updatedRoom = await db.room.update({
      where: { id: roomId },
      data: {
        user: { disconnect: { id: userId } },
        ...(!isSelfLeave ? { inviteCode: crypto.randomUUID() } : {}),
      },
      select: { inviteCode: true },
    });

    // Remove departed/kicked member from active Stream calls in this room
    const streamClient = getStreamServerClient();
    if (streamClient) {
      const roomMeetings = await db.meeting.findMany({
        where: { roomId },
        select: { streamCallId: true },
      });
      await Promise.allSettled(
        roomMeetings.map((m) =>
          streamClient.video
            .call("default", m.streamCallId)
            .updateCallMembers({ remove_members: [userId] })
        )
      );
    }

    return NextResponse.json({
      message: isSelfLeave ? "You left the room." : "Member removed and invite code rotated.",
      inviteCode: isAdmin ? updatedRoom.inviteCode : null,
    });
  } catch (error) {
    console.error("[MEMBER_DELETE]", error);
    return NextResponse.json({ message: "Could not remove this member." }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();
    const body = await parseJsonBody(request);
    if (!body) return NextResponse.json({ message: "Invalid JSON payload." }, { status: 400 });

    const roomId = typeof body.id === "string" ? body.id : "";
    const userId = typeof body.userId === "string" ? body.userId : "";
    if (!roomId || !userId) {
      return NextResponse.json({ message: "Room ID and member ID are required." }, { status: 400 });
    }

    const room = await getMemberRoom(roomId, profile.id);
    if (!room) return NextResponse.json({ message: "Room not found." }, { status: 404 });
    if (room.admin !== profile.id) return forbidden();
    if (!(await getMemberRoom(roomId, userId))) {
      return NextResponse.json({ message: "The new admin must be a member of this room." }, { status: 400 });
    }

    await db.room.update({ where: { id: roomId }, data: { admin: userId } });
    return NextResponse.json({ message: "Room admin updated." });
  } catch (error) {
    console.error("[MEMBER_PUT]", error);
    return NextResponse.json({ message: "Could not update the room admin." }, { status: 500 });
  }
}
