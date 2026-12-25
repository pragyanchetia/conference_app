import { Prisma } from "@prisma/client";
import { currentProfile } from "@/lib/current-profile";
import { db } from "@/lib/db";
import { getApprovedInviteRoomIds } from "@/lib/invite-access";
import { getRequestId, logger } from "@/lib/logger";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { withRetry } from "@/lib/retry";
import { getStreamServerClient } from "@/lib/stream-server";
import { NextRequest, NextResponse } from "next/server";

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
  const requestId = getRequestId(request.headers);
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
    logger.error("room.get_failed", { requestId, operation: "ROOM_GET" }, error);
    return NextResponse.json(
      { message: "Could not load rooms." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: NextRequest) {
  const requestId = getRequestId(request.headers);
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();

    const rate = await checkRateLimit(`room-create:${profile.id}`, 10, 15 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Too many rooms created recently. Please try again later." },
        {
          status: 429,
          headers: { ...NO_STORE_HEADERS, "Retry-After": String(rate.retryAfterSeconds) },
        }
      );
    }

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
    logger.info("room.created", { requestId, userId: profile.id, roomId: room.id });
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
    logger.error("room.post_failed", { requestId, operation: "ROOM_POST" }, error);
    return NextResponse.json({ message: "Could not create room." }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const requestId = getRequestId(request.headers);
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();

    const updateType = request.nextUrl.searchParams.get("update");
    const body = await parseJsonBody(request);
    if (!body) return NextResponse.json({ message: "Invalid JSON payload." }, { status: 400 });

    if (updateType === "join-room") {
      // Protect invite codes against brute-force guessing per IP and per account (#24)
      const ip = getClientIp(request.headers);
      const [ipRate, userRate] = await Promise.all([
        checkRateLimit(`join-room-ip:${ip}`, 15, 15 * 60 * 1000),
        checkRateLimit(`join-room-user:${profile.id}`, 10, 15 * 60 * 1000),
      ]);
      if (!ipRate.allowed || !userRate.allowed) {
        const retryAfter = Math.max(ipRate.retryAfterSeconds, userRate.retryAfterSeconds);
        return NextResponse.json(
          { message: "Too many invite code attempts. Please try again later." },
          {
            status: 429,
            headers: { ...NO_STORE_HEADERS, "Retry-After": String(retryAfter) },
          }
        );
      }

      const inviteCode =
        typeof body.inviteCode === "string"
          ? body.inviteCode.trim()
          : typeof body.InviteCode === "string"
          ? body.InviteCode.trim()
          : "";
      if (!inviteCode || inviteCode.length > 128) {
        return NextResponse.json({ message: "Invite code is required." }, { status: 400 });
      }

      const room = await db.room.findUnique({ where: { inviteCode } });
      if (!room) {
        return NextResponse.json({ message: "That invite code was not found." }, { status: 404 });
      }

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

      // Add newly joined (or re-invited) member to upcoming/active Stream calls in this room
      const streamClient = getStreamServerClient();
      if (streamClient) {
        await streamClient
          .upsertUsers({
            users: {
              [profile.id]: {
                id: profile.id,
                name: profile.name || profile.email || profile.id,
                image: profile.image || undefined,
              },
            },
          })
          .catch(() => undefined);

        const activeMeetings = await db.meeting.findMany({
          where: { roomId: room.id, endedAt: null },
          select: { streamCallId: true },
        });
        await Promise.allSettled(
          activeMeetings.map(async (m) => {
            const call = streamClient.video.call("default", m.streamCallId);
            await call.unblockUser({ user_id: profile.id }).catch(() => undefined);
            await withRetry(
              () => call.updateCallMembers({ update_members: [{ user_id: profile.id }] }),
              { maxAttempts: 2, baseDelayMs: 150 }
            );
          })
        );
      }

      logger.info("room.member_joined", { requestId, userId: profile.id, roomId: room.id });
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
      if (!id || !name)
        return NextResponse.json({ message: "Room ID and name are required." }, { status: 400 });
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
      logger.info("room.invite_rotated", { requestId, userId: profile.id, roomId: id });
      return NextResponse.json(room);
    }

    return NextResponse.json({ message: "Invalid update type." }, { status: 400 });
  } catch (error) {
    logger.error("room.put_failed", { requestId, operation: "ROOM_PUT" }, error);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ message: "Conflict while updating room." }, { status: 409 });
    }
    return NextResponse.json({ message: "Could not update the room." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const requestId = getRequestId(request.headers);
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

    // Fetch only active/unended Stream calls before deleting room in DB
    const activeMeetings = await db.meeting.findMany({
      where: { roomId: id, endedAt: null },
      select: { streamCallId: true },
    });

    await db.room.delete({ where: { id } });

    const streamClient = getStreamServerClient();
    if (streamClient && activeMeetings.length > 0) {
      await Promise.allSettled(
        activeMeetings.map((m) =>
          withRetry(
            () => streamClient.video.call("default", m.streamCallId).endCall(),
            { maxAttempts: 2, baseDelayMs: 150 }
          )
        )
      );
    }

    logger.info("room.deleted", { requestId, userId: profile.id, roomId: id });
    return NextResponse.json({ message: "Room deleted successfully." });
  } catch (error) {
    logger.error("room.delete_failed", { requestId, operation: "ROOM_DELETE" }, error);
    return NextResponse.json({ message: "Could not delete the room." }, { status: 500 });
  }
}
