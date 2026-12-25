import { redirect } from "next/navigation";
import { currentProfile } from "@/lib/current-profile";
import { currentRooms } from "@/lib/current-user-room";
import CreateRoomForm from "@/components/forms/create-room-form";
import JoinRoomForm from "@/components/forms/join-room-form";
import MyRooms from "@/components/my-rooms";

const UserHome = async ({ params }: { params: { id: string[] } }) => {
  const profile = await currentProfile();
  if (!profile) {
    redirect("/api/auth/clear-session");
  }

  const requestedId = params.id?.[0];
  if (requestedId !== profile.id || (params.id && params.id.length > 1)) {
    redirect(`/user/${profile.id}`);
  }

  const rooms = await currentRooms();

  return (
    <div className="mx-auto w-full max-w-6xl">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-white">Welcome, {profile.name || profile.email}</h1>
        <p className="mt-1 text-sm text-slate-400">
          Create a new conference room, join an existing team with an invite code, or open one of your rooms.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-6 text-white lg:grid-cols-[1fr_1.6fr]">
        <div className="flex flex-col gap-6">
          <CreateRoomForm />
          <JoinRoomForm />
        </div>
        <div>
          <MyRooms initialRooms={rooms} currentUserId={profile.id} />
        </div>
      </div>
    </div>
  );
};

export default UserHome;
