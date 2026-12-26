"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import axios from "axios";
import {
  ArrowLeft,
  CalendarDays,
  Clock,
  PlayCircle,
  Presentation,
  UserRound,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import RefreshButton from "@/components/refresh-button";
import BoardReplayPlayer from "@/components/studio/board-replay-player";
import type {
  BoardTimelineEventRecord,
  SmartBoardElement,
} from "@/types/smart-board";

type Participant = {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
  joinedAt: string | null;
  leftAt: string | null;
};

type Recording = {
  filename: string;
  url: string;
  startTime: string | null;
  endTime: string | null;
};

type MeetingDetail = {
  meeting: {
    id: string;
    streamCallId: string;
    title: string;
    description: string | null;
    startsAt: string;
    endedAt: string | null;
    createdBy: { id: string; name: string | null; email: string } | null;
  };
  participants: Participant[];
  recordings: Recording[];
};

type BoardRecordingPayload = {
  board: {
    id: string;
    durationMs: number;
    eventCount: number;
    elementCount: number;
    updatedAt: string;
  } | null;
  elements: SmartBoardElement[];
  events: BoardTimelineEventRecord[];
};

const formatDateTime = (value: string | null) =>
  value ? new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—";

const formatTime = (value: string | null) =>
  value ? new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—";

const formatDuration = (startIso: string, endIso: string | null) => {
  if (!endIso) return "—";
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  const totalMinutes = Math.round(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours && minutes) return `${hours}h ${minutes}m`;
  if (hours) return `${hours}h`;
  return `${Math.max(totalMinutes, 1)}m`;
};

const PreviousMeetingDetails = () => {
  const params = useParams();
  const roomId = Array.isArray(params.id) ? params.id[0] : String(params.id ?? "");
  const meetId = Array.isArray(params.meetid) ? params.meetid[0] : String(params.meetid ?? "");

  const [data, setData] = useState<MeetingDetail | null>(null);
  const [boardData, setBoardData] = useState<BoardRecordingPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadDetails = useCallback(async () => {
    if (!roomId || !meetId) return;
    try {
      const [meetingRes, boardRes] = await Promise.all([
        axios.get<MeetingDetail>("/api/meeting", {
          params: { roomId, callId: meetId, detail: 1, _t: Date.now() },
        }),
        axios
          .get<BoardRecordingPayload>("/api/meeting/board", {
            params: { roomId, callId: meetId, includeEvents: 1, _t: Date.now() },
          })
          .catch(() => ({ data: { board: null, elements: [], events: [] } })),
      ]);
      setData(meetingRes.data);
      setBoardData(boardRes.data);
      setError(null);
    } catch (err: any) {
      setError(err?.response?.data?.message || "Could not load this meeting.");
    } finally {
      setIsLoading(false);
    }
  }, [meetId, roomId]);

  useEffect(() => {
    void loadDetails();
  }, [loadDetails]);

  const topBar = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Link
        href={`/room/${roomId}/previous`}
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-400 transition hover:text-white"
      >
        <ArrowLeft size={16} /> Back to previous meetings
      </Link>
      <RefreshButton
        onRefresh={loadDetails}
        title="Refresh meeting participants, call recordings, and Smart Board recording"
      />
    </div>
  );

  if (isLoading) {
    return (
      <section className="space-y-6 text-white">
        {topBar}
        <div className="h-40 animate-pulse rounded-2xl bg-dark-1" />
        <div className="h-64 animate-pulse rounded-2xl bg-dark-1" />
      </section>
    );
  }

  if (error || !data) {
    return (
      <section className="space-y-6 text-white">
        {topBar}
        <p className="rounded-2xl bg-dark-1 p-6 text-slate-300">{error || "Meeting not found."}</p>
      </section>
    );
  }

  const { meeting, participants, recordings } = data;
  const description =
    meeting.description && meeting.description !== meeting.title ? meeting.description : null;
  const hostDisplayName =
    meeting.createdBy?.name || meeting.createdBy?.email || "Host";

  const hasBoardContent = Boolean(
    boardData &&
      (boardData.elements.length > 0 || boardData.events.length > 0)
  );

  return (
    <section className="space-y-6 text-white">
      {topBar}

      <div className="rounded-3xl border border-white/5 bg-dark-1 p-6 sm:p-8">
        <h1 className="break-words text-3xl font-extrabold sm:text-4xl">{meeting.title}</h1>
        {description && <p className="mt-3 max-w-2xl text-sm text-slate-400">{description}</p>}

        <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-2xl bg-dark-3 p-4">
            <dt className="flex items-center gap-2 text-xs uppercase tracking-wide text-slate-500">
              <CalendarDays size={14} /> Started
            </dt>
            <dd className="mt-1.5 text-sm font-semibold">{formatDateTime(meeting.startsAt)}</dd>
          </div>
          <div className="rounded-2xl bg-dark-3 p-4">
            <dt className="flex items-center gap-2 text-xs uppercase tracking-wide text-slate-500">
              <Clock size={14} /> Duration
            </dt>
            <dd className="mt-1.5 text-sm font-semibold">
              {formatDuration(meeting.startsAt, meeting.endedAt)}
            </dd>
          </div>
          <div className="rounded-2xl bg-dark-3 p-4">
            <dt className="flex items-center gap-2 text-xs uppercase tracking-wide text-slate-500">
              <UserRound size={14} /> Hosted by
            </dt>
            <dd className="mt-1.5 truncate text-sm font-semibold">{hostDisplayName}</dd>
          </div>
        </dl>
      </div>

      {/* Dedicated Separate Smart Board Recording & Interactive Replay */}
      <div
        id="smart-board-recording"
        className="rounded-3xl border border-sky-400/20 bg-dark-1 p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <Presentation size={18} className="text-sky-400" />
              Smart Board Recording
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Saved separately from standard call video — replay every board interaction, screenshot, frozen screen share, and Pointer handover.
            </p>
          </div>
          {hasBoardContent && boardData && (
            <span className="rounded-full border border-sky-400/25 bg-sky-500/10 px-3 py-1 text-xs font-semibold text-sky-300">
              {boardData.events.length} timeline{" "}
              {boardData.events.length === 1 ? "step" : "steps"} ·{" "}
              {boardData.elements.length} final{" "}
              {boardData.elements.length === 1 ? "item" : "items"}
            </span>
          )}
        </div>

        {hasBoardContent && boardData ? (
          <div className="mt-4">
            <BoardReplayPlayer
              finalElements={boardData.elements}
              events={boardData.events}
              defaultHostName={hostDisplayName}
              meetingTitle={meeting.title}
            />
          </div>
        ) : (
          <p className="mt-3 text-sm text-slate-400">
            No Smart Board drawings, screenshots, or screen snapshots were recorded in this meeting.
          </p>
        )}
      </div>

      {/* Call Audio / Video Recordings (Stream MP4) */}
      <div className="rounded-3xl border border-white/5 bg-dark-1 p-6">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <PlayCircle size={18} className="text-sky-400" /> Call Video Recordings ({recordings.length})
        </h2>
        {recordings.length > 0 ? (
          <ul className="mt-4 space-y-2">
            {recordings.map((rec) => (
              <li
                key={rec.url}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-dark-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{rec.filename}</p>
                  <p className="text-xs text-slate-400">{formatDateTime(rec.startTime)}</p>
                </div>
                <Button
                  type="button"
                  onClick={() => window.open(rec.url, "_blank", "noopener,noreferrer")}
                  className="rounded-xl bg-sky-400 font-semibold text-dark-2 hover:bg-sky-500"
                >
                  Play Video
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-slate-400">
            No call audio/video recordings are available for this meeting.
          </p>
        )}
      </div>

      {/* Participants */}
      <div className="rounded-3xl border border-white/5 bg-dark-1 p-6">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Users size={18} className="text-sky-400" /> Participants ({participants.length})
        </h2>
        {participants.length > 0 ? (
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {participants.map((p) => (
              <li key={p.id} className="flex items-center gap-3 rounded-2xl bg-dark-3 px-3 py-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-dark-4 text-sm font-bold uppercase text-sky-400">
                  {(p.name || p.email || "?").charAt(0)}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{p.name || p.email || "Member"}</p>
                  {p.email && p.name && (
                    <p className="truncate text-xs text-slate-500">{p.email}</p>
                  )}
                  {p.joinedAt && (
                    <p className="text-xs text-slate-400">
                      {formatTime(p.joinedAt)} – {formatTime(p.leftAt)}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-slate-400">
            No participant activity was recorded for this meeting.
          </p>
        )}
      </div>
    </section>
  );
};

export default PreviousMeetingDetails;
