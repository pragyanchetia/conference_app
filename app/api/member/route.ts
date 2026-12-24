import { currentProfile } from "@/lib/current-profile";
import { db } from "@/lib/db";
import { getApprovedInviteUserIds } from "@/lib/invite-access";
import { getStreamServerClient } from "@/lib/stream-server";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
};

const unauthorized = () =>
  NextResponse.json({ message: "Please log in first." }, { status: 401, headers: NO_STORE_HEADERS });
const forbidden = () =>
  NextResponse.json(
    { message: "Only this room's admin can manage members." },
    { status: 403, headers: NO_STORE_HEADERS }
  );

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
    if (!id) {
      return NextResponse.json(
        { message: "Room ID is required." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const room = await getMemberRoom(id, profile.id);
    if (!room) {
      return NextResponse.json(
        { message: "Room not found." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const [members, approvedSet] = await Promise.all([
      db.user.findMany({
        where: { room: { some: { id } } },
        select: { id: true, name: true, email: true, image: true },
        orderBy: { name: "asc" },
      }),
      getApprovedInviteUserIds(id),
    ]);

    const isRequesterAdmin = room.admin === profile.id;

    const enrichedMembers = members.map((member) => ({
      ...member,
      hasInviteAccess:
        member.id === room.admin ||
        (isRequesterAdmin || member.id === profile.id ? approvedSet.has(member.id) : false),
    }));

    return NextResponse.json(
      { members: enrichedMembers, adminId: room.admin },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error("[MEMBER_GET]", error);
    return NextResponse.json(
      { message: "Could not load room members." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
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
      return NextResponse.json(
        { message: "Room ID and member ID are required." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const room = await getMemberRoom(roomId, profile.id);
    if (!room) {
      return NextResponse.json(
        { message: "Room not found." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const isSelfLeave = userId === profile.id;
    const isAdmin = room.admin === profile.id;

    if (!isSelfLeave && !isAdmin) return forbidden();

    if (room.admin === userId) {
      return NextResponse.json(
        { message: "Room admins cannot leave the room. Delete the room instead if it is no longer needed." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const target = await getMemberRoom(roomId, userId);
    if (!target) {
      return NextResponse.json(
        { message: "Member not found in this room." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    // Revoke any shared invite code approval for the departing/removed member
    await db.roomInviteAccess.deleteMany({ where: { roomId, userId } }).catch(() => undefined);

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

    return NextResponse.json(
      {
        message: isSelfLeave ? "You left the room." : "Member removed and invite code rotated.",
        inviteCode: isAdmin ? updatedRoom.inviteCode : null,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error("[MEMBER_DELETE]", error);
    return NextResponse.json(
      { message: "Could not remove this member." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

/**
 * Admin-only endpoint to approve or revoke a room member's permission
 * to view and copy (never rotate/change) the room's invite code.
 */
export async function PATCH(request: NextRequest) {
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

    const roomId = typeof body.id === "string" ? body.id.trim() : "";
    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    const approved = Boolean(body.approved);

    if (!roomId || !userId) {
      return NextResponse.json(
        { message: "Room ID and member ID are required." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const room = await getMemberRoom(roomId, profile.id);
    if (!room) {
      return NextResponse.json(
        { message: "Room not found." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    if (room.admin !== profile.id) {
      return NextResponse.json(
        { message: "Only the room admin can approve or revoke invite code access." },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    if (userId === room.admin) {
      return NextResponse.json(
        { message: "The room admin already has full invite code access." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (!(await getMemberRoom(roomId, userId))) {
      return NextResponse.json(
        { message: "That user is not a member of this room." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    if (approved) {
      await db.roomInviteAccess.upsert({
        where: { roomId_userId: { roomId, userId } },
        create: { roomId, userId },
        update: {},
      });
    } else {
      await db.roomInviteAccess.deleteMany({
        where: { roomId, userId },
      });
    }

    return NextResponse.json(
      {
        message: approved
          ? "Member approved to view and copy the invite code."
          : "Invite code access revoked for member.",
        userId,
        approved,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error("[MEMBER_PATCH_INVITE_ACCESS]", error);
    return NextResponse.json(
      { message: "Could not update invite code sharing permission." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
