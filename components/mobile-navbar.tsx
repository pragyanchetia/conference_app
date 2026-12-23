"use client";

import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetTrigger,
} from "@/components/ui/sheet";
import { sidebarLinks } from "@/constants";
import { cn } from "@/lib/utils";
import { useRoomMeetings } from "@/providers/room-meetings-provider";
import Image from "next/image";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";

const MobileNav = ({ roomName }: { roomName?: string }) => {
  const pathname = usePathname();
  const params = useParams();
  const roomId = Array.isArray(params.id) ? params.id[0] : String(params.id ?? "");
  const { ongoingCalls } = useRoomMeetings();
  const liveCount = ongoingCalls.length;

  return (
    <Sheet>
      <SheetTrigger asChild>
        <button type="button" aria-label="Open room navigation" className="relative sm:hidden">
          <Image src="/icons/hamburger.svg" width={30} height={30} alt="Menu" />
          {liveCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-emerald-400" />
          )}
        </button>
      </SheetTrigger>
      <SheetContent side="left" className="border-none bg-dark-1 text-white">
        <div className="border-b border-white/10 pb-4">
          <Link href="/" className="flex items-center gap-2">
            <Image src="/icons/logo.svg" width={28} height={28} alt="Confo logo" />
            <span className="text-xl font-extrabold uppercase text-sky-400">Confo</span>
          </Link>
          {roomName && (
            <p className="mt-2 truncate text-xs text-slate-400">
              Room: <span className="font-semibold text-sky-300">{roomName}</span>
            </p>
          )}
        </div>

        <nav className="mt-6 flex flex-col gap-2">
          {sidebarLinks.map((link) => {
            const href = link.route === "/" ? `/room/${roomId}` : `/room/${roomId}${link.route}`;
            const isActive =
              pathname === href || (link.route !== "/" && pathname?.startsWith(`${href}/`));
            const showLiveBadge =
              liveCount > 0 && (link.route === "/" || link.route === "/upcoming");

            return (
              <SheetClose asChild key={link.route}>
                <Link
                  href={href}
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-semibold transition",
                    {
                      "bg-sky-400 text-dark-2": isActive,
                      "text-slate-300 hover:bg-dark-3 hover:text-white": !isActive,
                    }
                  )}
                >
                  <span className="flex items-center gap-3">
                    <Image
                      src={link.imgUrl}
                      alt=""
                      width={20}
                      height={20}
                      className={cn({ "brightness-0": isActive })}
                    />
                    <span>{link.label}</span>
                  </span>
                  {showLiveBadge && (
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-bold",
                        isActive
                          ? "bg-dark-2/20 text-dark-2"
                          : "bg-emerald-500/20 text-emerald-300"
                      )}
                    >
                      {liveCount} Live
                    </span>
                  )}
                </Link>
              </SheetClose>
            );
          })}
        </nav>
      </SheetContent>
    </Sheet>
  );
};

export default MobileNav;
