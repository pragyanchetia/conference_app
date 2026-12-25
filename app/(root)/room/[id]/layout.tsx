import { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentProfile } from "@/lib/current-profile";
import { currentRoom } from "@/lib/current-room";
import StreamVideoProvider from "@/providers/stream-video-providers";
import { RoomMeetingsProvider } from "@/providers/room-meetings-provider";
import RoomShell from "@/components/room-shell";
import { Button } from "@/components/ui/button";

const RoomLayout = async ({
  children,
  params,
}: Readonly<{
  children: ReactNode;
  params: { id: string };
}>) => {
  const profile = await currentProfile();
  if (!profile) {
    redirect(
      `/api/auth/clear-session?callbackUrl=${encodeURIComponent(`/room/${params.id}`)}`
    );
  }

  const room = await currentRoom(params.id);
  if (!room) {
    return (
      <div className="mx-auto my-16 max-w-lg rounded-2xl border border-red-400/20 bg-dark-1 p-8 text-center text-white shadow-xl">
        <h1 className="text-2xl font-bold text-red-300">Room Access Denied</h1>
        <p className="mt-3 text-sm text-slate-300">
          You are not a member of this room, or this room no longer exists. Ask the room admin for a current invite code to join.
        </p>
        <div className="mt-6 flex justify-center">
          <Link href={`/user/${profile.id}`}>
            <Button className="bg-sky-400 text-slate-950 hover:bg-sky-500">Back to My Rooms</Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <StreamVideoProvider>
      <RoomMeetingsProvider roomId={room.id} roomAdminId={room.admin}>
        <RoomShell roomName={room.name}>{children}</RoomShell>
      </RoomMeetingsProvider>
    </StreamVideoProvider>
  );
};

export default RoomLayout;
