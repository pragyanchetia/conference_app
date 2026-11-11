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
    <aside className="sticky top-24 hidden h-fit w-fit flex-col justify-between rounded-2xl bg-dark-1 p-4 text-white sm:flex lg:w-[248px]">
      {roomName && (
        <div className="mb-4 hidden border-b border-white/10 px-3 pb-3 lg:block">
          <p className="text-xs uppercase tracking-wider text-slate-400">Active Room</p>
          <p className="mt-1 truncate text-base font-bold text-sky-300">{roomName}</p>
        </div>
      )}
      <div className="flex flex-col gap-2">
        {sidebarLinks.map((link) => {
          const href = link.route === "/" ? `/room/${id}` : `/room/${id}${link.route}`;
          const isActive = pathname === href;

          return (
            <Link
              href={href}
              key={link.label}
              className={cn(
                "flex items-center justify-start gap-3 rounded-xl px-3.5 py-3 transition",
                {
                  "bg-blue-1 text-white": isActive,
                  "text-slate-300 hover:bg-dark-3 hover:text-white": !isActive,
                }
              )}
            >
              <Image src={link.imgUrl} alt={link.label} width={22} height={22} />
              <span className="text-sm font-semibold max-lg:hidden">{link.label}</span>
            </Link>
          );
        })}
      </div>
    </aside>
  );
};

export default Sidebar;
