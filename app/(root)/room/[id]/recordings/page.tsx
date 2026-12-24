"use client";

import { useState } from "react";
import CallList from "@/components/call-list";
import RefreshButton from "@/components/refresh-button";
import { useRoomMeetings } from "@/providers/room-meetings-provider";

const Recordings = () => {
  const { refreshMeetings } = useRoomMeetings();
  const [reloadTrigger, setReloadTrigger] = useState(0);

  const handleRefresh = async () => {
    await refreshMeetings({ silent: true });
    setReloadTrigger((n) => n + 1);
  };

  return (
    <section className="flex size-full flex-col gap-8 text-white">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">Recordings</h1>
          <p className="mt-2 text-sm text-slate-400">
            Recordings available for meetings in your account.
          </p>
        </div>
        <RefreshButton
          onRefresh={handleRefresh}
          title="Refresh available recordings"
        />
      </div>
      <CallList type="recordings" reloadTrigger={reloadTrigger} />
    </section>
  );
};

export default Recordings;
