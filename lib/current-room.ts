import "server-only";
import * as React from "react";
import { currentProfile } from "@/lib/current-profile";
import { db } from "@/lib/db";
import { getApprovedInviteRoomIds } from "@/lib/invite-access";

const withRequestCache: <T extends (...args: any[]) => any>(fn: T) => T =
  typeof React.cache === "function" ? React.cache : (fn) => fn;

export const currentRoom = withRequestCache(async (id: string) => {
  if (!id) return null;
  const profile = await currentProfile();
  if (!profile) return null;

  const room = await db.room.findFirst({
    where: { id, user: { some: { id: profile.id } } },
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

  const isAdmin = room.admin === profile.id;
  const approvedRooms = isAdmin
    ? new Set<string>([room.id])
    : await getApprovedInviteRoomIds(profile.id, [room.id]);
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
});
