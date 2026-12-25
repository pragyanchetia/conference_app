import { NextRequest, NextResponse } from "next/server";

const SESSION_COOKIE_NAMES = [
  "authjs.session-token",
  "__Secure-authjs.session-token",
  "next-auth.session-token",
  "__Secure-next-auth.session-token",
  "authjs.callback-url",
  "__Secure-authjs.callback-url",
];

function sanitizeRedirectPath(raw: string | null): string | null {
  if (!raw) return null;
  if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return null;
}

/**
 * Clears stale or revoked JWT session cookies when a DB user no longer exists
 * or `sessionVersion` was rotated, preventing `/login` <-> `/user/[id]` redirect loops.
 */
export async function GET(request: NextRequest) {
  const safeCallback = sanitizeRedirectPath(request.nextUrl.searchParams.get("callbackUrl"));
  const loginUrl = new URL("/login", request.nextUrl);
  loginUrl.searchParams.set("sessionExpired", "1");
  if (safeCallback) {
    loginUrl.searchParams.set("callbackUrl", safeCallback);
  }

  const response = NextResponse.redirect(loginUrl);
  for (const name of SESSION_COOKIE_NAMES) {
    response.cookies.set(name, "", {
      path: "/",
      maxAge: 0,
      expires: new Date(0),
      httpOnly: true,
      sameSite: "lax",
    });
  }
  return response;
}
