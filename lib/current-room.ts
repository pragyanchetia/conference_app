import "server-only";

import { auth } from "@/auth";
import { db } from "@/lib/db";
import { getApprovedInviteRoomIds } from "@/lib/invite-access";

export const currentRoom = async (id: string) => {
  if (!id) return null;
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return null;

  const room = await db.room.findFirst({
    where: { id, user: { some: { id: userId } } },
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
  });

  if (!room) return null;

  const isAdmin = room.admin === userId;
  const approvedRooms = isAdmin
    ? new Set<string>([room.id])
    : await getApprovedInviteRoomIds(userId, [room.id]);
  const canViewInvite = isAdmin || approvedRooms.has(room.id);

  return {
    id: room.id,
    name: room.name,
    description: room.description,
    // Expose inviteCode only to the room's admin or members explicitly approved by the admin
    inviteCode: canViewInvite ? room.inviteCode : null,
    hasInviteAccess: canViewInvite,
    admin: room.admin,
    memberCount: room._count.user,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  };
};
