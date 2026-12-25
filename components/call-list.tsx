"use client";

import { useParams, useRouter } from "next/navigation";
import { useGetCalls } from "@/hooks/useGetCalls";
import MeetingCard from "./meeting-card";
import { LoaderCircle } from "lucide-react";
import { toast } from "./ui/use-toast";

const CallList = ({
  type,
  reloadTrigger = 0,
}: {
  type: "ongoing" | "upcoming" | "ended" | "recordings";
  reloadTrigger?: number;
}) => {
  const {
    ongoingCalls,
    endedCalls,
    upcomingCalls,
    callRecordings,
    recordingsError,
    isLoading,
    endingCallId,
    endMeeting,
    canManageMeeting,
  } = useGetCalls(type, reloadTrigger);
  const router = useRouter();
  const params = useParams();
  const roomId = Array.isArray(params.id) ? params.id[0] : String(params.id ?? "");

  const noCallsMessage =
    type === "ongoing"
      ? "No ongoing meetings right now."
      : type === "ended"
      ? "No previous calls in this room yet. Ongoing calls move here once ended by the host."
      : type === "recordings"
      ? "No recordings available for this room."
      : "No upcoming scheduled calls.";

  if (isLoading) {
    return (
      <div className="flex justify-center p-12 text-sky-400">
        <LoaderCircle className="animate-spin" size={32} />
      </div>
    );
  }

  if (type === "recordings") {
    if (recordingsError) {
      return (
        <p className="rounded-xl border border-red-400/20 bg-dark-1 p-6 text-sm text-red-200">
          {recordingsError}
        </p>
      );
    }

    return (
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {callRecordings.length ? (
          callRecordings.map((item) => (
            <MeetingCard
              key={`${item.streamCallId}-${item.url}-${item.startTime}`}
              icon="/icons/recordings.svg"
              title={item.meetingTitle || item.filename || "Meeting recording"}
              subtitle={
                item.filename && item.filename !== item.meetingTitle
                  ? item.filename
                  : undefined
              }
              date={
                item.startTime ? new Date(item.startTime).toLocaleString() : "Date unavailable"
              }
              buttonIcon1="/icons/play.svg"
              buttonText="Play"
              link={item.url || "#"}
              handleClick={() => {
                if (item.url) window.open(item.url, "_blank", "noopener,noreferrer");
              }}
            />
          ))
        ) : (
          <p className="rounded-xl bg-dark-1 p-6 text-base text-slate-300">{noCallsMessage}</p>
        )}
      </div>
    );
  }

  const calls =
    type === "ongoing" ? ongoingCalls : type === "ended" ? endedCalls : upcomingCalls;

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
      {calls.length ? (
        calls.map((meeting) => {
          const startsAt = meeting.startsAt
            ? new Date(meeting.startsAt).toLocaleString()
            : "Date unavailable";
          const relativeLink =
            type === "ended"
              ? `/room/${roomId}/previous/${meeting.streamCallId}`
              : `/room/${roomId}/meeting/${meeting.streamCallId}`;
          const hostName =
            meeting.createdBy?.name || meeting.createdBy?.email || undefined;

          return (
            <MeetingCard
              key={meeting.id}
              icon={
                type === "ended"
                  ? "/icons/previous.svg"
                  : type === "ongoing"
                  ? "/icons/Video.svg"
                  : "/icons/upcoming.svg"
              }
              title={meeting.title}
              subtitle={
                meeting.description && meeting.description !== meeting.title
                  ? meeting.description
                  : undefined
              }
              hostName={hostName}
              date={startsAt}
              isPreviousMeeting={type === "ended"}
              isOngoingMeeting={type === "ongoing"}
              canEndMeeting={type === "ongoing" && canManageMeeting(meeting)}
              isEndingMeeting={endingCallId === meeting.streamCallId}
              onEndMeeting={async () => {
                const ok = await endMeeting(meeting.streamCallId);
                if (ok) toast({ title: "Meeting ended for everyone." });
              }}
              buttonText={type === "ongoing" ? "Join Live" : "Join"}
              link={relativeLink}
              handleClick={() => router.push(relativeLink)}
            />
          );
        })
      ) : (
        <p className="rounded-xl bg-dark-1 p-6 text-base text-slate-300">{noCallsMessage}</p>
      )}
    </div>
  );
};

export default CallList;
