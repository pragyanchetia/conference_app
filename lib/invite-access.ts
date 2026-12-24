import "server-only";

import { db } from "@/lib/db";

/**
 * Returns the set of userIds approved by the room admin to view & copy `roomId`'s invite code.
 * Gracefully returns an empty set if the `RoomInviteAccess` migration has not been applied yet.
 */
export async function getApprovedInviteUserIds(roomId: string): Promise<Set<string>> {
  if (!roomId) return new Set();
  try {
    const rows = await db.roomInviteAccess.findMany({
      where: { roomId },
      select: { userId: true },
    });
    return new Set(rows.map((r) => r.userId));
  } catch (error) {
    console.warn("[INVITE_ACCESS_ROOM_LOOKUP]", error);
    return new Set();
  }
}

/**
 * Returns the set of roomIds where `userId` has been approved by the room admin to view & copy the invite code.
 */
export async function getApprovedInviteRoomIds(
  userId: string,
  roomIds: string[]
): Promise<Set<string>> {
  if (!userId || roomIds.length === 0) return new Set();
  try {
    const rows = await db.roomInviteAccess.findMany({
      where: { userId, roomId: { in: roomIds } },
      select: { roomId: true },
    });
    return new Set(rows.map((r) => r.roomId));
  } catch (error) {
    console.warn("[INVITE_ACCESS_USER_LOOKUP]", error);
    return new Set();
  }
}
