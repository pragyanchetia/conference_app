"use client";

import CallList from "@/components/call-list";
import RefreshButton from "@/components/refresh-button";
import { useRoomMeetings } from "@/providers/room-meetings-provider";

const Previous = () => {
  const { refreshMeetings } = useRoomMeetings();

  return (
    <section className="flex size-full flex-col gap-8 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Previous</h1>
        <RefreshButton
          onRefresh={() => refreshMeetings({ silent: true })}
          title="Refresh previous meetings"
        />
      </div>

      <CallList type="ended" />
    </section>
  );
};

export default Previous;
