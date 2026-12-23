"use client";

import { sidebarLinks } from "@/constants";
import { cn } from "@/lib/utils";
import { useRoomMeetings } from "@/providers/room-meetings-provider";
import Image from "next/image";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";

const Sidebar = ({ roomName }: { roomName?: string }) => {
  const pathname = usePathname();
  const params = useParams();
  const id = Array.isArray(params.id) ? params.id[0] : String(params.id ?? "");
  const { ongoingCalls } = useRoomMeetings();
  const liveCount = ongoingCalls.length;

  return (
    <aside className="fixed left-0 top-20 z-40 hidden h-[calc(100vh-5rem)] w-20 flex-col border-r border-white/5 bg-dark-1 px-3 py-6 text-white sm:flex lg:w-64 lg:px-4">
      {roomName && (
        <div className="mb-5 hidden border-b border-white/5 px-3 pb-4 lg:block">
          <p className="text-[11px] font-medium uppercase tracking-widest text-slate-500">
            Active room
          </p>
          <div className="mt-1 flex items-center justify-between gap-2">
            <p className="truncate text-base font-bold text-sky-400">{roomName}</p>
            {liveCount > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" />
                {liveCount} Live
              </span>
            )}
          </div>
        </div>
      )}
      <nav className="flex flex-col gap-1.5">
        {sidebarLinks.map((link) => {
          const href = link.route === "/" ? `/room/${id}` : `/room/${id}${link.route}`;
          const isActive =
            pathname === href || (link.route !== "/" && pathname?.startsWith(`${href}/`));
          const showLiveBadge =
            liveCount > 0 && (link.route === "/" || link.route === "/upcoming");

          return (
            <Link
              href={href}
              key={link.label}
              title={link.label}
              className={cn(
                "relative flex items-center justify-center gap-3 rounded-2xl px-3.5 py-3 text-sm font-semibold transition lg:justify-between",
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
                  width={22}
                  height={22}
                  className={cn({ "brightness-0": isActive })}
                />
                <span className="max-lg:hidden">{link.label}</span>
              </span>

              {showLiveBadge && (
                <>
                  <span
                    className={cn(
                      "hidden rounded-full px-2 py-0.5 text-[11px] font-bold lg:inline-flex",
                      isActive
                        ? "bg-dark-2/20 text-dark-2"
                        : "bg-emerald-500/20 text-emerald-300"
                    )}
                  >
                    {liveCount}
                  </span>
                  <span className="absolute right-2.5 top-2.5 size-2 rounded-full bg-emerald-400 lg:hidden" />
                </>
              )}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
};

export default Sidebar;
