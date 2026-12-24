import { Prisma } from "@prisma/client";
import { currentProfile } from "@/lib/current-profile";
import { db } from "@/lib/db";
import { getApprovedInviteRoomIds } from "@/lib/invite-access";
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
    { message: "You do not have permission to do that." },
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

async function isRoomAdmin(roomId: string, userId: string) {
  const room = await db.room.findFirst({
    where: { id: roomId, user: { some: { id: userId } } },
    select: { id: true, admin: true },
  });
  return room?.admin === userId ? room : null;
}

export async function GET(request: NextRequest) {
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();

    const singleId = request.nextUrl.searchParams.get("id");
    if (singleId) {
      const room = await db.room.findFirst({
        where: { id: singleId, user: { some: { id: profile.id } } },
        select: {
          id: true,
          name: true,
          description: true,
          inviteCode: true,
          admin: true,
          _count: { select: { user: true } },
        },
      });
      if (!room) {
        return NextResponse.json(
          { message: "Room not found." },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }

      const isAdmin = room.admin === profile.id;
      const approvedRooms = isAdmin
        ? new Set<string>([room.id])
        : await getApprovedInviteRoomIds(profile.id, [room.id]);
      const canViewInvite = isAdmin || approvedRooms.has(room.id);

      return NextResponse.json(
        {
          id: room.id,
          name: room.name,
          description: room.description,
          inviteCode: canViewInvite ? room.inviteCode : null,
          hasInviteAccess: canViewInvite,
          admin: room.admin,
          memberCount: room._count.user,
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    const rooms = await db.room.findMany({
      where: { user: { some: { id: profile.id } } },
      select: {
        id: true,
        name: true,
        description: true,
        inviteCode: true,
        admin: true,
        _count: { select: { user: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    const nonAdminRoomIds = rooms.filter((r) => r.admin !== profile.id).map((r) => r.id);
    const approvedRoomIds = await getApprovedInviteRoomIds(profile.id, nonAdminRoomIds);

    return NextResponse.json(
      rooms.map((room) => {
        const canViewInvite = room.admin === profile.id || approvedRoomIds.has(room.id);
        return {
          id: room.id,
          name: room.name,
          description: room.description,
          inviteCode: canViewInvite ? room.inviteCode : null,
          hasInviteAccess: canViewInvite,
          admin: room.admin,
          memberCount: room._count.user,
        };
      }),
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error("[ROOM_GET]", error);
    return NextResponse.json(
      { message: "Could not load rooms." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();

    const body = await parseJsonBody(request);
    if (!body) return NextResponse.json({ message: "Invalid JSON payload." }, { status: 400 });

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const description = typeof body.description === "string" ? body.description.trim() : "";
    if (!name || name.length > 80) {
      return NextResponse.json(
        { message: "Room name is required and must be under 80 characters." },
        { status: 400 }
      );
    }
    if (description.length > 2000) {
      return NextResponse.json({ message: "Room description is too long." }, { status: 400 });
    }

    const room = await db.room.create({
      data: {
        name,
        description,
        inviteCode: crypto.randomUUID(),
        admin: profile.id,
        user: { connect: { id: profile.id } },
      },
      select: {
        id: true,
        name: true,
        description: true,
        inviteCode: true,
        admin: true,
        _count: { select: { user: true } },
      },
    });
    return NextResponse.json(
      {
        id: room.id,
        name: room.name,
        description: room.description,
        inviteCode: room.inviteCode,
        hasInviteAccess: true,
        admin: room.admin,
        memberCount: room._count.user,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[ROOM_POST]", error);
    return NextResponse.json({ message: "Could not create room." }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();

    const updateType = request.nextUrl.searchParams.get("update");
    const body = await parseJsonBody(request);
    if (!body) return NextResponse.json({ message: "Invalid JSON payload." }, { status: 400 });

    if (updateType === "join-room") {
      const inviteCode =
        typeof body.inviteCode === "string"
          ? body.inviteCode.trim()
          : typeof body.InviteCode === "string"
          ? body.InviteCode.trim()
          : "";
      if (!inviteCode) return NextResponse.json({ message: "Invite code is required." }, { status: 400 });

      const room = await db.room.findUnique({ where: { inviteCode } });
      if (!room) return NextResponse.json({ message: "That invite code was not found." }, { status: 404 });

      const alreadyMember = await db.room.findFirst({
        where: { id: room.id, user: { some: { id: profile.id } } },
        select: { id: true, name: true, description: true, admin: true },
      });
      if (alreadyMember) return NextResponse.json(alreadyMember);

      const joined = await db.room.update({
        where: { id: room.id },
        data: { user: { connect: { id: profile.id } } },
        select: { id: true, name: true, description: true, admin: true },
      });

      // Add newly joined member to any upcoming/active Stream calls in this room
      const streamClient = getStreamServerClient();
      if (streamClient) {
        const activeMeetings = await db.meeting.findMany({
          where: { roomId: room.id, endedAt: null },
          select: { streamCallId: true },
        });
        await Promise.allSettled(
          activeMeetings.map((m) =>
            streamClient.video
              .call("default", m.streamCallId)
              .updateCallMembers({ update_members: [{ user_id: profile.id }] })
          )
        );
      }

      return NextResponse.json(joined);
    }

    if (updateType === "update-details") {
      const id = typeof body.id === "string" ? body.id : "";
      const name =
        typeof body.name === "string"
          ? body.name.trim()
          : typeof body.Name === "string"
          ? body.Name.trim()
          : "";
      const description =
        typeof body.description === "string"
          ? body.description.trim()
          : typeof body.Description === "string"
          ? body.Description.trim()
          : "";
      if (!id || !name) return NextResponse.json({ message: "Room ID and name are required." }, { status: 400 });
      if (name.length > 80 || description.length > 2000) {
        return NextResponse.json({ message: "Room details are too long." }, { status: 400 });
      }
      if (!(await isRoomAdmin(id, profile.id))) return forbidden();

      const room = await db.room.update({ where: { id }, data: { name, description } });
      return NextResponse.json(room);
    }

    if (updateType === "regenerate-invite") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return NextResponse.json({ message: "Room ID is required." }, { status: 400 });
      // Strictly enforce that ONLY the room admin can rotate/change the invite code
      if (!(await isRoomAdmin(id, profile.id))) {
        return NextResponse.json(
          { message: "Only the room admin can change the invite code." },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }

      const room = await db.room.update({
        where: { id },
        data: { inviteCode: crypto.randomUUID() },
        select: { id: true, inviteCode: true },
      });
      return NextResponse.json(room);
    }

    return NextResponse.json({ message: "Invalid update type." }, { status: 400 });
  } catch (error) {
    console.error("[ROOM_PUT]", error);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ message: "Conflict while updating room." }, { status: 409 });
    }
    return NextResponse.json({ message: "Could not update the room." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();

    let id = request.nextUrl.searchParams.get("id") || "";
    if (!id) {
      const body = await parseJsonBody(request);
      id = typeof body?.id === "string" ? body.id : "";
    }
    if (!id) return NextResponse.json({ message: "Room ID is required." }, { status: 400 });
    if (!(await isRoomAdmin(id, profile.id))) return forbidden();

    // Fetch associated Stream call IDs before deleting room in DB so we can clean them up in Stream
    const meetings = await db.meeting.findMany({
      where: { roomId: id },
      select: { streamCallId: true },
    });

    await db.room.delete({ where: { id } });

    const streamClient = getStreamServerClient();
    if (streamClient && meetings.length > 0) {
      await Promise.allSettled(
        meetings.map((m) => streamClient.video.call("default", m.streamCallId).endCall())
      );
    }

    return NextResponse.json({ message: "Room deleted successfully." });
  } catch (error) {
    console.error("[ROOM_DELETE]", error);
    return NextResponse.json({ message: "Could not delete the room." }, { status: 500 });
  }
}
