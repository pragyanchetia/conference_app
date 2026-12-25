import type { NextAuthConfig } from "next-auth";

export const authConfig = {
  trustHost: true,
  session: {
    strategy: "jwt",
    maxAge: 7 * 24 * 60 * 60, // 7 days instead of 30-day default
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  providers: [],
  callbacks: {
    authorized({ auth, request: { nextUrl } }) {
      const userId = (auth?.user as { id?: string } | undefined)?.id || auth?.user?.email;
      const isLoggedIn = Boolean(userId);
      const { pathname } = nextUrl;
      const isAuthPage = pathname === "/login" || pathname === "/signup";
      const isProtectedPage =
        pathname.startsWith("/user") ||
        pathname.startsWith("/room");

      if (isAuthPage) {
        // Allow rendering /login when explicitly clearing an expired or revoked DB session
        if (nextUrl.searchParams.get("sessionExpired") === "1") {
          return true;
        }
        if (isLoggedIn) {
          const targetId = (auth?.user as { id?: string } | undefined)?.id;
          return Response.redirect(new URL(targetId ? `/user/${targetId}` : "/", nextUrl));
        }
        return true;
      }

      if (isProtectedPage && !isLoggedIn) {
        const loginUrl = new URL("/login", nextUrl);
        loginUrl.searchParams.set("callbackUrl", `${pathname}${nextUrl.search}`);
        return Response.redirect(loginUrl);
      }

      return true;
    },
  },
} satisfies NextAuthConfig;
