import { currentProfile } from "@/lib/current-profile";
import { db } from "@/lib/db";
import { getApprovedInviteUserIds } from "@/lib/invite-access";
import { getRequestId, logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";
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
  const requestId = getRequestId(request.headers);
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
    logger.error("member.get_failed", { requestId, operation: "MEMBER_GET" }, error);
    return NextResponse.json(
      { message: "Could not load room members." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(request: NextRequest) {
  const requestId = getRequestId(request.headers);
  try {
    const profile = await currentProfile();
    if (!profile) return unauthorized();

    const rate = await checkRateLimit(`member-mutate:${profile.id}`, 30, 5 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Too many member updates. Please wait a moment." },
        {
          status: 429,
          headers: { ...NO_STORE_HEADERS, "Retry-After": String(rate.retryAfterSeconds) },
        }
      );
    }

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
        {
          message:
            "Transfer admin ownership to another member first, or delete the room if it is no longer needed.",
        },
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

    // Atomically revoke invite access, disconnect member, and rotate invite code when kicked (#14)
    const updatedRoom = await db.$transaction(async (tx) => {
      await tx.roomInviteAccess.deleteMany({ where: { roomId, userId } });
      return tx.room.update({
        where: { id: roomId },
        data: {
          user: { disconnect: { id: userId } },
          ...(!isSelfLeave ? { inviteCode: crypto.randomUUID() } : {}),
        },
        select: { inviteCode: true },
      });
    });

    // Disconnect & revoke access on ONLY active/upcoming unended Stream calls with retries (#3, #25, #36)
    let streamSyncWarning = false;
    const streamClient = getStreamServerClient();
    if (streamClient) {
      const activeRoomMeetings = await db.meeting.findMany({
        where: { roomId, endedAt: null },
        select: { streamCallId: true },
      });

      const results = await Promise.allSettled(
        activeRoomMeetings.map(async (m) => {
          const call = streamClient.video.call("default", m.streamCallId);
          await withRetry(
            () => call.updateCallMembers({ remove_members: [userId] }),
            { maxAttempts: 2, baseDelayMs: 150 }
          );
          if (!isSelfLeave) {
            // `blockUser` immediately kicks an active participant from the live WebRTC session
            // and prevents rejoining that call with an already-minted Stream token (#3, #25).
            await withRetry(
              () => call.blockUser({ user_id: userId }),
              { maxAttempts: 2, baseDelayMs: 150 }
            );
          }
        })
      );

      if (results.some((r) => r.status === "rejected")) {
        streamSyncWarning = true;
        logger.warn("member.stream_revocation_partial_failure", {
          requestId,
          roomId,
          removedUserId: userId,
        });
      }
    }

    logger.info("member.removed", {
      requestId,
      userId: profile.id,
      roomId,
      removedUserId: userId,
      isSelfLeave,
      streamSyncWarning,
    });

    return NextResponse.json(
      {
        message: isSelfLeave
          ? "You left the room."
          : streamSyncWarning
          ? "Member removed and invite code rotated (active call disconnect is still syncing)."
          : "Member removed and invite code rotated.",
        inviteCode: isAdmin ? updatedRoom.inviteCode : null,
        streamSyncWarning,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    logger.error("member.delete_failed", { requestId, operation: "MEMBER_DELETE" }, error);
    return NextResponse.json(
      { message: "Could not remove this member." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

/**
 * Admin-only endpoint supporting:
 * 1. `action === "transfer-admin"`: Atomically transfers room admin ownership to another member (#11, #16).
 * 2. Default: Approves or revokes a room member's permission to view & copy the room's invite code.
 */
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

    const roomId = typeof body.id === "string" ? body.id.trim() : "";
    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    const action = typeof body.action === "string" ? body.action.trim() : "invite-access";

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
        { message: "Only the room admin can perform this action." },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    if (!(await getMemberRoom(roomId, userId))) {
      return NextResponse.json(
        { message: "That user is not a member of this room." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    if (action === "transfer-admin") {
      if (userId === profile.id) {
        return NextResponse.json(
          { message: "You are already the admin of this room." },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const transferred = await db.$transaction(async (tx) => {
        const res = await tx.room.updateMany({
          where: { id: roomId, admin: profile.id },
          data: { admin: userId },
        });
        if (res.count === 0) return false;
        await tx.roomInviteAccess.deleteMany({ where: { roomId, userId } });
        return true;
      });

      if (!transferred) {
        return NextResponse.json(
          { message: "Admin ownership changed concurrently. Please refresh." },
          { status: 409, headers: NO_STORE_HEADERS }
        );
      }

      // Grant Stream call admin role on active calls to the new room admin
      const streamClient = getStreamServerClient();
      if (streamClient) {
        const activeCalls = await db.meeting.findMany({
          where: { roomId, endedAt: null },
          select: { streamCallId: true },
        });
        await Promise.allSettled(
          activeCalls.map((m) =>
            streamClient.video
              .call("default", m.streamCallId)
              .updateCallMembers({
                update_members: [{ user_id: userId, role: "admin" }],
              })
          )
        );
      }

      logger.info("member.admin_transferred", {
        requestId,
        roomId,
        previousAdminId: profile.id,
        newAdminId: userId,
      });

      return NextResponse.json(
        {
          message: "Room admin ownership transferred.",
          adminId: userId,
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    const approved = Boolean(body.approved);
    if (userId === room.admin) {
      return NextResponse.json(
        { message: "The room admin already has full invite code access." },
        { status: 400, headers: NO_STORE_HEADERS }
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
    logger.error("member.patch_failed", { requestId, operation: "MEMBER_PATCH" }, error);
    return NextResponse.json(
      { message: "Could not update member permissions." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
