"use client";

import { sidebarLinks } from "@/constants";
import { cn } from "@/lib/utils";
import Image from "next/image";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";

const Sidebar = ({ roomName }: { roomName?: string }) => {
  const pathname = usePathname();
  const params = useParams();
  const id = Array.isArray(params.id) ? params.id[0] : String(params.id ?? "");

  return (
    <aside className="fixed left-0 top-20 z-40 hidden h-[calc(100vh-5rem)] w-20 flex-col border-r border-white/5 bg-dark-1 px-3 py-6 text-white sm:flex lg:w-64 lg:px-4">
      {roomName && (
        <div className="mb-5 hidden border-b border-white/5 px-3 pb-4 lg:block">
          <p className="text-[11px] font-medium uppercase tracking-widest text-slate-500">
            Active room
          </p>
          <p className="mt-1 truncate text-base font-bold text-sky-400">{roomName}</p>
        </div>
      )}
      <nav className="flex flex-col gap-1.5">
        {sidebarLinks.map((link) => {
          const href = link.route === "/" ? `/room/${id}` : `/room/${id}${link.route}`;
          const isActive =
            pathname === href || (link.route !== "/" && pathname?.startsWith(`${href}/`));

          return (
            <Link
              href={href}
              key={link.label}
              title={link.label}
              className={cn(
                "flex items-center justify-center gap-3 rounded-2xl px-3.5 py-3 text-sm font-semibold transition lg:justify-start",
                {
                  "bg-sky-400 text-dark-2": isActive,
                  "text-slate-300 hover:bg-dark-3 hover:text-white": !isActive,
                }
              )}
            >
              <Image
                src={link.imgUrl}
                alt=""
                width={22}
                height={22}
                className={cn({ "brightness-0": isActive })}
              />
              <span className="max-lg:hidden">{link.label}</span>
            </Link>
          );
        })}
      </nav>
    </aside>
  );
};

export default Sidebar;
