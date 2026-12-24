import "server-only";

import { auth } from "@/auth";
import { db } from "@/lib/db";
import { getApprovedInviteRoomIds } from "@/lib/invite-access";

export const currentRooms = async () => {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return [];

  const rooms = await db.room.findMany({
    where: { user: { some: { id: userId } } },
    select: {
      id: true,
      name: true,
      description: true,
      inviteCode: true,
      admin: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { user: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const nonAdminRoomIds = rooms.filter((r) => r.admin !== userId).map((r) => r.id);
  const approvedRoomIds = await getApprovedInviteRoomIds(userId, nonAdminRoomIds);

  return rooms.map((room) => {
    const canViewInvite = room.admin === userId || approvedRoomIds.has(room.id);
    return {
      id: room.id,
      name: room.name,
      description: room.description,
      inviteCode: canViewInvite ? room.inviteCode : null,
      hasInviteAccess: canViewInvite,
      admin: room.admin,
      memberCount: room._count.user,
      createdAt: room.createdAt,
      updatedAt: room.updatedAt,
    };
  });
};
