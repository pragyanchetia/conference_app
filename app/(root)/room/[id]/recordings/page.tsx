"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import axios from "axios";
import { LoaderCircle, PlayCircle, Presentation } from "lucide-react";
import CallList from "@/components/call-list";
import MeetingCard from "@/components/meeting-card";
import RefreshButton from "@/components/refresh-button";
import { cn } from "@/lib/utils";
import { useRoomMeetings } from "@/providers/room-meetings-provider";
import type { MeetingBoardRecordingSummary } from "@/types/smart-board";

const Recordings = () => {
  const params = useParams();
  const router = useRouter();
  const roomId = Array.isArray(params?.id) ? params.id[0] : String(params?.id ?? "");

  const { refreshMeetings } = useRoomMeetings();
  const [reloadTrigger, setReloadTrigger] = useState(0);
  const [activeTab, setActiveTab] = useState<"video" | "board">("video");

  const [boardRecordings, setBoardRecordings] = useState<MeetingBoardRecordingSummary[]>([]);
  const [isLoadingBoards, setIsLoadingBoards] = useState(false);
  const [boardsError, setBoardsError] = useState<string | null>(null);

  const loadBoardRecordings = useCallback(async () => {
    if (!roomId) return;
    setIsLoadingBoards(true);
    setBoardsError(null);
    try {
      const res = await axios.get<{
        boardRecordings: MeetingBoardRecordingSummary[];
      }>("/api/meeting/board", {
        params: { roomId, scope: "recordings", _t: Date.now() },
      });
      setBoardRecordings(res.data.boardRecordings || []);
    } catch (err: any) {
      setBoardsError(
        err?.response?.data?.message || "Could not load Smart Board recordings."
      );
    } finally {
      setIsLoadingBoards(false);
    }
  }, [roomId]);

  useEffect(() => {
    void loadBoardRecordings();
  }, [loadBoardRecordings, reloadTrigger]);

  const handleRefresh = async () => {
    await refreshMeetings({ silent: true });
    setReloadTrigger((n) => n + 1);
  };

  return (
    <section className="flex size-full flex-col gap-6 text-white">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">Recordings</h1>
          <p className="mt-2 text-sm text-slate-400">
            Call audio/video recordings and separate interactive Smart Board recordings for this room.
          </p>
        </div>
        <RefreshButton
          onRefresh={handleRefresh}
          title="Refresh call and Smart Board recordings"
        />
      </div>

      {/* Segmented Switcher: Standard Video Recordings vs. Smart Board Recordings */}
      <div className="flex w-fit flex-wrap items-center gap-1.5 rounded-2xl border border-white/10 bg-dark-1 p-1.5 text-xs font-semibold sm:text-sm">
        <button
          type="button"
          onClick={() => setActiveTab("video")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2 transition",
            activeTab === "video"
              ? "bg-sky-400 text-slate-950 shadow"
              : "text-slate-300 hover:text-white"
          )}
        >
          <PlayCircle size={16} />
          <span>Call Video Recordings</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("board")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2 transition",
            activeTab === "board"
              ? "bg-sky-400 text-slate-950 shadow"
              : "text-slate-300 hover:text-white"
          )}
        >
          <Presentation size={16} />
          <span>Smart Board Recordings</span>
          {boardRecordings.length > 0 && (
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-xs font-bold",
                activeTab === "board"
                  ? "bg-slate-950/20 text-slate-950"
                  : "bg-sky-400/15 text-sky-300"
              )}
            >
              {boardRecordings.length}
            </span>
          )}
        </button>
      </div>

      {activeTab === "video" ? (
        <CallList type="recordings" reloadTrigger={reloadTrigger} />
      ) : isLoadingBoards ? (
        <div className="flex justify-center p-12 text-sky-400">
          <LoaderCircle className="animate-spin" size={32} />
        </div>
      ) : boardsError ? (
        <p className="rounded-xl border border-red-400/20 bg-dark-1 p-6 text-sm text-red-200">
          {boardsError}
        </p>
      ) : boardRecordings.length > 0 ? (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          {boardRecordings.map((item) => {
            const replayLink = `/room/${roomId}/previous/${item.streamCallId}#smart-board-recording`;
            return (
              <MeetingCard
                key={item.boardId}
                icon="/icons/recordings.svg"
                title={item.meetingTitle}
                subtitle={`Smart Board Recording · ${item.eventCount} timeline ${
                  item.eventCount === 1 ? "step" : "steps"
                } · ${item.elementCount} persistent ${
                  item.elementCount === 1 ? "item" : "items"
                }`}
                date={new Date(item.startsAt).toLocaleString()}
                buttonIcon1="/icons/play.svg"
                buttonText="Replay Board"
                link={replayLink}
                handleClick={() => router.push(replayLink)}
              />
            );
          })}
        </div>
      ) : (
        <p className="rounded-xl bg-dark-1 p-6 text-base text-slate-300">
          No Smart Board recordings in this room yet. Draw, paste screenshots, or freeze a shared screen on the Smart Board during a call to record one automatically.
        </p>
      )}
    </section>
  );
};

export default Recordings;
