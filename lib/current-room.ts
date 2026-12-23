import "server-only";

import { auth } from "@/auth";
import { db } from "@/lib/db";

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

  return {
    id: room.id,
    name: room.name,
    description: room.description,
    // Only expose inviteCode to the room's admin so removed members cannot retain or scrape invite codes
    inviteCode: room.admin === userId ? room.inviteCode : null,
    admin: room.admin,
    memberCount: room._count.user,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  };
};
