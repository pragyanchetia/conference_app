import "server-only";

import { auth } from "@/auth";
import { db } from "@/lib/db";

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

  return rooms.map((room) => ({
    id: room.id,
    name: room.name,
    description: room.description,
    inviteCode: room.admin === userId ? room.inviteCode : null,
    admin: room.admin,
    memberCount: room._count.user,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  }));
};
