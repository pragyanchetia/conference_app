"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { broadcastAuthSync, subscribeAuthSync } from "@/lib/share-meeting";
import { sanitizeCallbackUrl } from "@/components/forms/login-form";

const LAST_UID_KEY = "confo-last-auth-uid";

const CrossTabAuthSync = () => {
  const { data: session, status, update } = useSession();
  const pathname = usePathname();
  const router = useRouter();

  const userId = (session?.user as { id?: string } | undefined)?.id ?? null;
  const prevStateRef = useRef<{ initialized: boolean; userId: string | null }>({
    initialized: false,
    userId: null,
  });
  const redirectingRef = useRef(false);

  // Reset redirect lock when route settles
  useEffect(() => {
    redirectingRef.current = false;
  }, [pathname, userId]);

  // Listen for cross-tab sign-in / sign-out broadcasts + tab focus/visibility
  useEffect(() => {
    const revalidate = () => {
      void update();
    };

    const unsubscribe = subscribeAuthSync(revalidate);
    const onFocus = () => revalidate();
    const onVisibility = () => {
      if (document.visibilityState === "visible") revalidate();
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      unsubscribe();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [update]);

  // Broadcast OAuth/redirect login transitions to sibling tabs if localStorage uid changed
  useEffect(() => {
    if (status === "loading") return;
    try {
      const normalized = userId ?? "";
      const stored = window.localStorage.getItem(LAST_UID_KEY);
      if (stored !== null && stored !== normalized) {
        window.localStorage.setItem(LAST_UID_KEY, normalized);
        broadcastAuthSync("session-update");
      } else if (stored === null) {
        window.localStorage.setItem(LAST_UID_KEY, normalized);
      }
    } catch {
      // Ignore storage access errors
    }
  }, [status, userId]);

  // Keep current page / route strictly synchronized with session state
  useEffect(() => {
    if (status === "loading") return;

    const isProtectedRoute =
      pathname === "/user" ||
      Boolean(pathname?.startsWith("/user/")) ||
      pathname === "/room" ||
      Boolean(pathname?.startsWith("/room/"));

    const isAuthRoute =
      pathname === "/login" ||
      Boolean(pathname?.startsWith("/login/")) ||
      pathname === "/signup" ||
      Boolean(pathname?.startsWith("/signup/"));

    // 1. Signed out in another tab while viewing a protected route -> hard redirect to /login
    if (status === "unauthenticated" && isProtectedRoute) {
      if (!redirectingRef.current) {
        redirectingRef.current = true;
        window.location.replace("/login");
      }
      return;
    }

    // 2. Signed in (e.g. in another tab) while viewing /login or /signup -> redirect to workspace
    if (status === "authenticated" && userId && isAuthRoute) {
      if (!redirectingRef.current) {
        redirectingRef.current = true;
        const params =
          typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
        const safeCallback = sanitizeCallbackUrl(params?.get("callbackUrl") ?? null);
        const destination = safeCallback || `/user/${userId}`;
        router.replace(destination);
        router.refresh();
      }
      return;
    }

    // 3. Switched accounts in another tab while on /user/[oldId] -> move to active user's page
    if (status === "authenticated" && userId && pathname?.startsWith("/user/")) {
      const pathUserId = pathname.split("/")[2];
      if (pathUserId && pathUserId !== userId && !redirectingRef.current) {
        redirectingRef.current = true;
        window.location.replace(`/user/${userId}`);
        return;
      }
    }

    // 4. Session changed on `/` or `/room/...` -> refresh Server Components in-place
    if (!prevStateRef.current.initialized) {
      prevStateRef.current = { initialized: true, userId };
      return;
    }

    if (prevStateRef.current.userId !== userId) {
      prevStateRef.current = { initialized: true, userId };
      router.refresh();
    }
  }, [pathname, router, status, userId]);

  return null;
};

export default CrossTabAuthSync;
