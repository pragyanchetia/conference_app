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
    <div className="flex min-h-[calc(100vh-5rem)] w-full gap-6">
      <Sidebar roomName={roomName} />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="mb-4 flex items-center justify-between rounded-xl bg-dark-1 px-4 py-3 text-white sm:hidden">
          <span className="truncate text-sm font-semibold text-sky-300">{roomName}</span>
          <MobileNav roomName={roomName} />
        </div>
        <div className="flex-1">{children}</div>
      </div>
    </div>
  );
};

export default RoomShell;
