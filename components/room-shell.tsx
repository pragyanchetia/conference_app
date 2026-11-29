"use client";

import { ReactNode } from "react";
import { usePathname } from "next/navigation";
import Sidebar from "./sidebar";
import MobileNav from "./mobile-navbar";

const RoomShell = ({
  roomName,
  children,
}: {
  roomName: string;
  children: ReactNode;
}) => {
  const pathname = usePathname();
  const isActiveCall = pathname?.includes("/meeting/");

  if (isActiveCall) {
    return <div className="w-full">{children}</div>;
  }

  return (
    <div className="w-full">
      <Sidebar roomName={roomName} />
      <div className="min-w-0 sm:pl-20 lg:pl-64">
        <div className="mb-4 flex items-center justify-between rounded-2xl bg-dark-1 px-4 py-3 text-white sm:hidden">
          <span className="truncate text-sm font-semibold text-sky-400">{roomName}</span>
          <MobileNav roomName={roomName} />
        </div>
        <div className="mx-auto w-full max-w-5xl">{children}</div>
      </div>
    </div>
  );
};

export default RoomShell;
