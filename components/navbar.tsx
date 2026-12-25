"use client";

import { MouseEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import useUser from "@/hooks/useUser";
import { broadcastAuthSync } from "@/lib/share-meeting";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";

const Navbar = () => {
  const { user, isLoading } = useUser();
  const pathname = usePathname();

  const isHomePage = pathname === "/";
  const isUserPage = pathname === "/user" || Boolean(pathname?.startsWith("/user/"));
  const isActiveMeetingRoute = Boolean(pathname?.includes("/meeting/"));
  const isAuthPage =
    pathname === "/login" ||
    Boolean(pathname?.startsWith("/login/")) ||
    pathname === "/signup" ||
    Boolean(pathname?.startsWith("/signup/"));

  // Hide "My Rooms" on `/` (hero already has "Open My Rooms") and on `/user/...`
  const showMyRooms = !isHomePage && !isUserPage;

  const displayName = user?.name?.trim() || user?.email || "User";
  const initial = displayName.charAt(0).toUpperCase();

  const confirmLeaveMeetingNavigation = (event: MouseEvent<HTMLElement>) => {
    if (!isActiveMeetingRoute) return true;
    const confirmed = window.confirm(
      "You are currently on a meeting screen. Leave this call page?"
    );
    if (!confirmed) {
      event.preventDefault();
      return false;
    }
    return true;
  };

  const handleSignOut = async (event: MouseEvent<HTMLButtonElement>) => {
    if (!confirmLeaveMeetingNavigation(event)) return;
    broadcastAuthSync("sign-out");
    await signOut({ callbackUrl: "/login" });
  };

  return (
    <nav className="sticky top-0 z-50 flex h-20 w-full items-center justify-between gap-2 border-b border-white/5 bg-dark-1 px-3 py-3 sm:px-6 lg:px-10">
      <Link
        href="/"
        onClick={confirmLeaveMeetingNavigation}
        className="flex shrink-0 items-center gap-1.5 sm:gap-2.5"
        aria-label="Confo home"
      >
        <Image
          src="/icons/logo.svg"
          width={32}
          height={32}
          alt="Confo logo"
          className="size-7 shrink-0 sm:size-8"
        />
        <span className="text-lg font-extrabold uppercase tracking-tight text-sky-400 sm:text-2xl">
          Confo
        </span>
      </Link>

      {isLoading ? (
        isAuthPage ? null : (
          <div className="h-9 w-28 animate-pulse rounded-full bg-dark-3 sm:w-36" />
        )
      ) : user ? (
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
          <div
            title={displayName}
            className="flex min-w-0 items-center gap-1.5 rounded-full border border-sky-400/35 bg-sky-400/10 px-2 py-1 shadow-sm sm:gap-2 sm:px-3.5 sm:py-1.5"
          >
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-sky-400 text-[11px] font-extrabold uppercase text-slate-950 sm:size-6 sm:text-xs">
              {initial}
            </span>
            <span
              className={cn(
                "truncate text-xs font-bold tracking-wide text-sky-300 sm:max-w-[160px] sm:text-sm",
                showMyRooms ? "hidden max-w-[78px] min-[410px]:inline" : "max-w-[105px]"
              )}
            >
              {displayName}
            </span>
          </div>

          {showMyRooms && (
            <Link
              href={`/user/${user.id}`}
              onClick={confirmLeaveMeetingNavigation}
              className="shrink-0"
            >
              <Button
                variant="outline"
                className="h-8 border-white/15 bg-dark-3 px-2.5 text-xs font-semibold text-white hover:bg-dark-4 hover:text-white sm:h-10 sm:px-4 sm:text-sm"
              >
                My Rooms
              </Button>
            </Link>
          )}

          <Button
            onClick={(e) => void handleSignOut(e)}
            className="h-8 shrink-0 bg-sky-400 px-2.5 text-xs font-semibold text-slate-950 hover:bg-sky-500 sm:h-10 sm:px-4 sm:text-sm"
          >
            Sign out
          </Button>
        </div>
      ) : isAuthPage ? null : (
        <div className="flex shrink-0 items-center gap-2.5 text-xs font-semibold sm:gap-4 sm:text-sm">
          <Link href="/login" className="text-slate-200 transition hover:text-sky-300">
            Login
          </Link>
          <Link
            href="/signup"
            className="rounded-md bg-sky-400 px-3 py-1.5 text-slate-950 transition hover:bg-sky-500 sm:px-4 sm:py-2"
          >
            Sign up
          </Link>
        </div>
      )}
    </nav>
  );
};

export default Navbar;
