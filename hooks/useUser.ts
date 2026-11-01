"use client";

import { useSession } from "next-auth/react";
import { userType } from "@/components/data-for-lists/data-list";

const useUser = () => {
  const { data: session, status } = useSession();

  const sessionUser = session?.user as
    | { id?: string; name?: string | null; email?: string | null; image?: string | null }
    | undefined;

  const user: userType | undefined = sessionUser?.id
    ? {
        id: sessionUser.id,
        name: sessionUser.name ?? null,
        email: sessionUser.email ?? "",
        image: sessionUser.image ?? null,
      }
    : undefined;

  return { user, isLoading: status === "loading" };
};

export default useUser;
