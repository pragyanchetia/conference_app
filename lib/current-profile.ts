import "server-only";

import { auth } from "@/auth";
import { db } from "@/lib/db";

const profileSelect = {
  id: true,
  name: true,
  email: true,
  image: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const currentProfile = async () => {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return null;

  return db.user.findUnique({
    where: { id: userId },
    select: profileSelect,
  });
};
