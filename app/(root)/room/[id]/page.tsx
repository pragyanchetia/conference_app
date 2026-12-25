import { redirect } from "next/navigation";
import { currentProfile } from "@/lib/current-profile";
import { currentRoom } from "@/lib/current-room";
import MeetingTypeList from "@/components/meeting-type-list";

const RoomHome = async ({ params }: { params: { id: string } }) => {
  const [profile, room] = await Promise.all([currentProfile(), currentRoom(params.id)]);
  if (!profile) {
    redirect(`/api/auth/clear-session?callbackUrl=${encodeURIComponent(`/room/${params.id}`)}`);
  }
  if (!room) {
    redirect(`/user/${profile.id}`);
  }

  return (
    <section className="gap-5 text-white">
      <MeetingTypeList initialRoom={room} currentUserId={profile.id} />
    </section>
  );
};

export default RoomHome;
