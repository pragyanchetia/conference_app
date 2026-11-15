"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import axios from "axios";
import DatePicker from "react-datepicker";
import { Copy, RefreshCw } from "lucide-react";
import HomeCard from "./home-card";
import MeetingModal from "./meeting-modal";
import { useToast } from "./ui/use-toast";
import { Textarea } from "./ui/textarea";
import { Input } from "./ui/input";
import MemberCore from "./member-core";
import { meetingRecordType, roomType } from "./data-for-lists/data-list";
import useUser from "@/hooks/useUser";

type MeetingState = "isScheduleMeeting" | "isJoiningMeeting" | undefined;

const MeetingTypeList = ({ initialRoom }: { initialRoom: roomType }) => {
  const router = useRouter();
  const { toast } = useToast();
  const { user } = useUser();

  const [room, setRoom] = useState<roomType>(initialRoom);
  const [meetingState, setMeetingState] = useState<MeetingState>();
  const [createdMeeting, setCreatedMeeting] = useState<meetingRecordType | null>(null);
  const [values, setValues] = useState({ dateTime: new Date(Date.now() + 15 * 60_000), description: "", link: "" });
  const [isCreating, setIsCreating] = useState(false);
  const [isRotatingInvite, setIsRotatingInvite] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    setRoom(initialRoom);
  }, [initialRoom]);

  // Live ticking clock (updates every 15s so the minute display stays accurate)
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const roomId = room.id;
  const isAdmin = Boolean(user?.id && room.admin === user.id);

  const meetingLink =
    createdMeeting && typeof window !== "undefined"
      ? `${window.location.origin}/room/${roomId}/meeting/${createdMeeting.streamCallId}`
      : "";

  const createMeeting = async (instant = false) => {
    if (isCreating) return;
    if (!user?.id) {
      toast({ title: "Please log in to create a meeting." });
      return;
    }
    if (!instant && values.dateTime.getTime() < Date.now() - 60_000) {
      toast({ title: "Choose a time in the future." });
      return;
    }

    setIsCreating(true);
    try {
      const response = await axios.post<{ meeting: meetingRecordType }>("/api/meeting", {
        roomId,
        instant,
        startsAt: (instant ? new Date() : values.dateTime).toISOString(),
        description: values.description.trim(),
      });
      const meeting = response.data.meeting;
      setCreatedMeeting(meeting);

      if (instant) {
        router.push(`/room/${roomId}/meeting/${meeting.streamCallId}`);
      } else {
        toast({ title: "Meeting scheduled for all room members." });
      }
    } catch (error: any) {
      console.error("Could not create meeting:", error);
      toast({
        title: error?.response?.data?.message || "Failed to create the meeting. Please try again.",
      });
    } finally {
      setIsCreating(false);
    }
  };

  const rotateInviteCode = async () => {
    if (isRotatingInvite) return;
    setIsRotatingInvite(true);
    try {
      const res = await axios.put<{ inviteCode: string }>(
        "/api/room?update=regenerate-invite",
        { id: roomId }
      );
      setRoom((prev) => ({ ...prev, inviteCode: res.data.inviteCode }));
      toast({ description: "New invite code generated. Previous invite codes are now invalid." });
    } catch (error: any) {
      toast({ description: error?.response?.data?.message || "Could not rotate invite code." });
    } finally {
      setIsRotatingInvite(false);
    }
  };

  const joinMeeting = () => {
    const value = values.link.trim();
    if (!value) {
      toast({ title: "Paste a meeting link first." });
      return;
    }
    try {
      const url = new URL(value, window.location.origin);
      const match = url.pathname.match(/^\/room\/([^/]+)\/meeting\/([^/]+)\/?$/);
      if (url.origin !== window.location.origin || !match) {
        toast({ title: "That does not look like a valid Confo meeting link." });
        return;
      }
      setMeetingState(undefined);
      router.push(url.pathname);
    } catch {
      toast({ title: "Please enter a valid meeting link." });
    }
  };

  return (
    <>
      <div className="grid min-h-[300px] grid-cols-1 gap-5 rounded-[20px] bg-hero bg-cover bg-center p-5 md:grid-cols-[1.2fr_.8fr] lg:p-8">
        <div className="flex flex-col justify-between gap-4">
          <div className="flex flex-col items-start gap-2">
            <span className="inline-flex rounded-lg bg-black/40 px-3 py-1.5 text-sm font-semibold">
              Room: {room.name}
            </span>
            {room.description && (
              <p className="max-w-lg rounded-lg bg-black/30 px-3 py-1.5 text-xs text-slate-200">
                {room.description}
              </p>
            )}
            {isAdmin && room.inviteCode && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-black/45 px-3 py-2 text-xs sm:text-sm">
                <span>
                  Admin Invite Code:{" "}
                  <code className="font-mono font-semibold text-emerald-300">{room.inviteCode}</code>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(room.inviteCode!);
                    toast({ description: "Invite code copied." });
                  }}
                  className="inline-flex items-center gap-1 rounded bg-white/10 px-2 py-1 text-xs hover:bg-white/20"
                  title="Copy invite code"
                >
                  <Copy size={12} /> Copy
                </button>
                <button
                  type="button"
                  disabled={isRotatingInvite}
                  onClick={rotateInviteCode}
                  className="inline-flex items-center gap-1 rounded bg-white/10 px-2 py-1 text-xs hover:bg-white/20 disabled:opacity-50"
                  title="Generate a new invite code and invalidate the old one"
                >
                  <RefreshCw size={12} className={isRotatingInvite ? "animate-spin" : ""} /> Rotate
                </button>
              </div>
            )}
          </div>
          <div>
            <h1 className="text-4xl font-extrabold lg:text-6xl">
              {now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}
            </h1>
            <p className="mt-1 text-base text-sky-100 lg:text-lg">
              {new Intl.DateTimeFormat("en-US", { dateStyle: "full" }).format(now)}
            </p>
          </div>
        </div>
        <div className="max-h-[340px] overflow-auto rounded-[14px] bg-dark-3/95 p-1">
          <MemberCore
            onInviteRotated={(newCode) =>
              setRoom((prev) => ({ ...prev, inviteCode: newCode }))
            }
            onAdminChanged={(newAdminId) =>
              setRoom((prev) => ({ ...prev, admin: newAdminId }))
            }
          />
        </div>
      </div>

      <section className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <HomeCard
          img="/icons/add-meeting.svg"
          title={isCreating ? "Starting..." : "New Meeting"}
          description="Start an instant video call"
          disabled={isCreating}
          handleClick={() => void createMeeting(true)}
        />
        <HomeCard
          img="/icons/join-meeting.svg"
          title="Join Meeting"
          description="Open via invitation link"
          className="bg-blue-1"
          handleClick={() => setMeetingState("isJoiningMeeting")}
        />
        <HomeCard
          img="/icons/schedule.svg"
          title="Schedule Meeting"
          description="Plan a call for your room"
          className="bg-purple-1"
          handleClick={() => {
            setCreatedMeeting(null);
            setValues((v) => ({ ...v, dateTime: new Date(Date.now() + 15 * 60_000), description: "" }));
            setMeetingState("isScheduleMeeting");
          }}
        />
        <HomeCard
          img="/icons/recordings.svg"
          title="View Recordings"
          description="Watch recorded sessions"
          className="bg-yellow-1"
          handleClick={() => router.push(`/room/${roomId}/recordings`)}
        />
      </section>

      {!createdMeeting ? (
        <MeetingModal
          isOpen={meetingState === "isScheduleMeeting"}
          onClose={() => setMeetingState(undefined)}
          title="Schedule a Room Meeting"
          buttonText={isCreating ? "Scheduling..." : "Schedule Meeting"}
          buttonDisabled={isCreating}
          handleClick={() => void createMeeting(false)}
        >
          <div className="flex flex-col gap-3">
            <label className="text-sm text-slate-200">Meeting title / agenda</label>
            <Textarea
              value={values.description}
              onChange={(event) => setValues({ ...values, description: event.target.value })}
              placeholder="e.g., Sprint Planning & Architecture Review"
              maxLength={180}
              className="border-white/10 bg-dark-3 text-white focus-visible:ring-0"
            />
            <label className="text-sm text-slate-200">Date and time</label>
            <DatePicker
              selected={values.dateTime}
              onChange={(date: Date | null) => {
                if (date) setValues({ ...values, dateTime: date });
              }}
              showTimeSelect
              timeFormat="HH:mm"
              timeIntervals={15}
              timeCaption="time"
              dateFormat="MMMM d, yyyy h:mm aa"
              minDate={new Date()}
              className="w-full rounded border border-white/10 bg-dark-3 p-2.5 text-white focus:outline-none"
            />
          </div>
        </MeetingModal>
      ) : (
        <MeetingModal
          isOpen={meetingState === "isScheduleMeeting"}
          onClose={() => {
            setMeetingState(undefined);
            setCreatedMeeting(null);
          }}
          title="Meeting Scheduled"
          className="text-center"
          handleClick={() => {
            void navigator.clipboard.writeText(meetingLink);
            toast({ title: "Meeting link copied." });
          }}
          image="/icons/checked.svg"
          buttonIcon="/icons/copy.svg"
          buttonText="Copy Meeting Link"
        />
      )}

      <MeetingModal
        isOpen={meetingState === "isJoiningMeeting"}
        onClose={() => setMeetingState(undefined)}
        title="Join a Meeting"
        className="text-center"
        buttonText="Join Meeting"
        handleClick={joinMeeting}
      >
        <Input
          value={values.link}
          onChange={(event) => setValues({ ...values, link: event.target.value })}
          placeholder="Paste your Confo meeting link"
          className="border-white/10 bg-dark-3 text-white focus-visible:ring-0"
        />
      </MeetingModal>
    </>
  );
};

export default MeetingTypeList;
