"use client";

import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetTrigger,
} from "@/components/ui/sheet";
import { sidebarLinks } from "@/constants";
import { cn } from "@/lib/utils";
import Image from "next/image";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";

const MobileNav = ({ roomName }: { roomName?: string }) => {
  const pathname = usePathname();
  const params = useParams();
  const roomId = Array.isArray(params.id) ? params.id[0] : String(params.id ?? "");

  return (
    <Sheet>
      <SheetTrigger asChild>
        <button type="button" aria-label="Open room navigation" className="sm:hidden">
          <Image src="/icons/hamburger.svg" width={30} height={30} alt="Menu" />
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

            return (
              <SheetClose asChild key={link.route}>
                <Link
                  href={href}
                  className={cn(
                    "flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold transition",
                    {
                      "bg-sky-400 text-dark-2": isActive,
                      "text-slate-300 hover:bg-dark-3 hover:text-white": !isActive,
                    }
                  )}
                >
                  <Image src={link.imgUrl} alt="" width={20} height={20} className={cn({ "brightness-0": isActive })} />
                  <span>{link.label}</span>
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
