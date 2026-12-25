import "server-only";
import * as React from "react";
import { auth } from "@/auth";
import { db } from "@/lib/db";

const withRequestCache: <T extends (...args: any[]) => any>(fn: T) => T =
  typeof React.cache === "function" ? React.cache : (fn) => fn;

const profileSelect = {
  id: true,
  name: true,
  email: true,
  image: true,
  sessionVersion: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const currentProfile = withRequestCache(async () => {
  const session = await auth();
  const sessionUser = session?.user as
    | { id?: string; sessionVersion?: number }
    | undefined;
  const userId = sessionUser?.id;
  if (!userId) return null;

  const user = await db.user.findUnique({
    where: { id: userId },
    select: profileSelect,
  });
  if (!user) return null;

  const tokenVersion =
    typeof sessionUser?.sessionVersion === "number" ? sessionUser.sessionVersion : 1;
  if (user.sessionVersion !== tokenVersion) {
    return null;
  }

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    image: user.image,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
});
