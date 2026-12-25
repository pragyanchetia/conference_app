import "server-only";
import * as React from "react";
import { currentProfile } from "@/lib/current-profile";
import { db } from "@/lib/db";
import { getApprovedInviteRoomIds } from "@/lib/invite-access";

const withRequestCache: <T extends (...args: any[]) => any>(fn: T) => T =
  typeof React.cache === "function" ? React.cache : (fn) => fn;

export const currentRooms = withRequestCache(async () => {
  const profile = await currentProfile();
  if (!profile) return [];

  const rooms = await db.room.findMany({
    where: { user: { some: { id: profile.id } } },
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

  const nonAdminRoomIds = rooms.filter((r) => r.admin !== profile.id).map((r) => r.id);
  const approvedRoomIds = await getApprovedInviteRoomIds(profile.id, nonAdminRoomIds);

  return rooms.map((room) => {
    const canViewInvite = room.admin === profile.id || approvedRoomIds.has(room.id);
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
});
