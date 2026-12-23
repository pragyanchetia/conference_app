import { ReactNode } from "react";
import { Metadata } from "next";

export const metadata: Metadata = {
  title: "Confo",
  description: "Video conference rooms",
  icons: { icon: "/icons/logo.svg" },
};

const HomeLayout = ({ children }: Readonly<{ children: ReactNode }>) => (
  <main className="relative min-h-[calc(100vh-5rem)]">
    <section className="flex min-h-[calc(100vh-5rem)] flex-1 flex-col px-4 py-8 sm:px-10">
      <div className="w-full">{children}</div>
    </section>
  </main>
);

export default HomeLayout;
