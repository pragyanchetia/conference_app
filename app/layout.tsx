import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import "@stream-io/video-react-sdk/dist/css/styles.css";
import "react-datepicker/dist/react-datepicker.css";
import Navbar from "@/components/navbar";
import AuthSessionProvider from "@/providers/session-provider";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Confo — Virtual Meeting Rooms",
  description: "Collaborative virtual conference rooms for teams and students",
  icons: {
    icon: "/icons/logo.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${inter.className} bg-dark-2`}>
        <AuthSessionProvider>
          <Navbar />
          {children}
          <Toaster />
        </AuthSessionProvider>
      </body>
    </html>
  );
}
