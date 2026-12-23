import { redirect } from "next/navigation";
import { currentRoom } from "@/lib/current-room";
import MeetingTypeList from "@/components/meeting-type-list";

const RoomHome = async ({ params }: { params: { id: string } }) => {
  const room = await currentRoom(params.id);
  if (!room) {
    redirect("/");
  }

  return (
    <section className="gap-5 text-white">
      <MeetingTypeList initialRoom={room} />
    </section>
  );
};

export default RoomHome;
