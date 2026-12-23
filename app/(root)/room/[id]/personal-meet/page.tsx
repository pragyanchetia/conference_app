"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import axios from "axios";
import { Copy, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/use-toast";
import { meetingRecordType } from "@/components/data-for-lists/data-list";

const PersonalMeet = () => {
  const params = useParams();
  const router = useRouter();
  const roomId = Array.isArray(params.id) ? params.id[0] : String(params.id ?? "");
  const [isStarting, setIsStarting] = useState(false);

  const persistentCallId = `personal-${roomId}`;
  const meetingPath = `/room/${roomId}/meeting/${persistentCallId}`;

  const startPersistentRoomCall = async () => {
    if (isStarting) return;
    setIsStarting(true);
    try {
      const res = await axios.post<{ meeting: meetingRecordType }>("/api/meeting", {
        roomId,
        instant: true,
        isPersonal: true,
      });
      router.push(`/room/${roomId}/meeting/${res.data.meeting.streamCallId}`);
    } catch (error: any) {
      toast({
        description: error?.response?.data?.message || "Could not start the room's always-on call.",
      });
    } finally {
      setIsStarting(false);
    }
  };

  const copyLink = () => {
    const fullUrl = `${window.location.origin}${meetingPath}`;
    void navigator.clipboard.writeText(fullUrl);
    toast({ description: "Persistent room call link copied." });
  };

  return (
    <section className="flex size-full flex-col gap-8 text-white">
      <div>
        <h1 className="text-3xl font-bold">Always-On Room Lounge</h1>
        <p className="mt-2 text-sm text-slate-400">
          A permanent, reusable drop-in video call link shared exclusively by members of this room.
        </p>
      </div>

      <div className="max-w-2xl space-y-5 rounded-2xl border border-white/10 bg-dark-1 p-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Room Call ID
          </p>
          <p className="mt-1 break-all font-mono text-sm text-sky-300">{persistentCallId}</p>
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Direct Member Link
          </p>
          <p className="mt-1 break-all text-sm text-slate-200">{meetingPath}</p>
        </div>

        <div className="flex flex-wrap gap-3 pt-2">
          <Button
            disabled={isStarting}
            onClick={startPersistentRoomCall}
            className="bg-blue-1 text-white hover:bg-blue-600"
          >
            <Video size={17} className="mr-2" />
            {isStarting ? "Opening Lounge..." : "Enter Room Lounge"}
          </Button>
          <Button
            type="button"
            onClick={copyLink}
            className="bg-dark-3 text-white hover:bg-dark-4"
          >
            <Copy size={16} className="mr-2" />
            Copy Lounge Link
          </Button>
        </div>
      </div>
    </section>
  );
};

export default PersonalMeet;
