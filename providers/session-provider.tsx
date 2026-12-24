"use client";

import { SessionProvider } from "next-auth/react";
import { ReactNode } from "react";
import CrossTabAuthSync from "@/components/cross-tab-auth-sync";

export default function AuthSessionProvider({ children }: { children: ReactNode }) {
  return (
    <SessionProvider refetchOnWindowFocus>
      <CrossTabAuthSync />
      {children}
    </SessionProvider>
  );
}
