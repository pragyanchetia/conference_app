"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import axios from "axios";
import DatePicker from "react-datepicker";
import {
  Check,
  Copy,
  KeyRound,
  PhoneOff,
  Radio,
  RefreshCw,
  Share2,
  ShieldOff,
  Users,
  Video,
} from "lucide-react";
import HomeCard from "./home-card";
import MeetingModal from "./meeting-modal";
import RefreshButton from "./refresh-button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { useToast } from "./ui/use-toast";
import { Textarea } from "./ui/textarea";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import MemberCore from "./member-core";
import { meetingRecordType, roomType, userType } from "./data-for-lists/data-list";
import useUser from "@/hooks/useUser";
import { useRoomMeetings } from "@/providers/room-meetings-provider";
import {
  broadcastDataSync,
  buildMeetingUrl,
  copyTextToClipboard,
  shareOrCopyMeetingLink,
  subscribeDataSync,
} from "@/lib/share-meeting";

type MeetingState = "isInstantMeeting" | "isScheduleMeeting" | "isJoiningMeeting" | undefined;

const MeetingTypeList = ({
  initialRoom,
  currentUserId,
}: {
  initialRoom: roomType;
  currentUserId?: string;
}) => {
  const router = useRouter();
  const { toast } = useToast();
  const { user } = useUser();
  const {
    ongoingCalls,
    refreshMeetings,
    upsertLocalMeeting,
    endMeeting,
    endingCallId,
    canManageMeeting,
  } = useRoomMeetings();

  const [room, setRoom] = useState<roomType>(initialRoom);
  const [roomMembers, setRoomMembers] = useState<userType[]>([]);
  const [memberRefreshSignal, setMemberRefreshSignal] = useState(0);
  const [isShareAccessOpen, setIsShareAccessOpen] = useState(false);
  const [togglingMemberId, setTogglingMemberId] = useState<string | null>(null);

  const [meetingState, setMeetingState] = useState<MeetingState>();
  const [createdMeeting, setCreatedMeeting] = useState<meetingRecordType | null>(null);
  const [values, setValues] = useState({
    dateTime: new Date(Date.now() + 15 * 60_000),
    description: "",
    link: "",
  });
  const [isCreating, setIsCreating] = useState(false);
  const [pendingIdempotencyKey, setPendingIdempotencyKey] = useState<string>(() =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  const [isRotatingInvite, setIsRotatingInvite] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    setRoom(initialRoom);
  }, [initialRoom]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const roomId = room.id;
  const effectiveUserId = user?.id ?? currentUserId ?? null;
  const isAdmin = Boolean(effectiveUserId && room.admin === effectiveUserId);

  const fetchRoomDetails = useCallback(async () => {
    if (!roomId) return;
    try {
      const res = await axios.get<roomType>("/api/room", {
        params: { id: roomId, _t: Date.now() },
      });
      if (res.data?.id) {
        setRoom((prev) => ({ ...prev, ...res.data }));
      }
    } catch {
      // Non-fatal background sync
    }
  }, [roomId]);

  const handleRefreshRoomPage = useCallback(async () => {
    setMemberRefreshSignal((s) => s + 1);
    await Promise.all([fetchRoomDetails(), refreshMeetings({ silent: true })]);
  }, [fetchRoomDetails, refreshMeetings]);

  useEffect(() => {
    return subscribeDataSync((msg) => {
      if (!msg.roomId || msg.roomId === roomId) {
        void fetchRoomDetails();
      }
    });
  }, [fetchRoomDetails, roomId]);

  const handleMembersLoaded = useCallback((loaded: userType[]) => {
    setRoomMembers(loaded);
  }, []);

  const handleToggleMemberInviteAccess = async (member: userType) => {
    if (togglingMemberId) return;
    const nextApproved = !member.hasInviteAccess;
    setTogglingMemberId(member.id);
    try {
      const res = await axios.patch("/api/member", {
        id: roomId,
        userId: member.id,
        approved: nextApproved,
      });
      setRoomMembers((prev) =>
        prev.map((m) =>
          m.id === member.id ? { ...m, hasInviteAccess: nextApproved } : m
        )
      );
      setMemberRefreshSignal((s) => s + 1);
      broadcastDataSync({ type: "members-changed", roomId });
      toast({
        description:
          res.data?.message ||
          (nextApproved
            ? "Member approved to view and copy the invite code."
            : "Invite code access revoked."),
      });
    } catch (error: any) {
      toast({
        description:
          error?.response?.data?.message || "Could not update invite code permission.",
      });
    } finally {
      setTogglingMemberId(null);
    }
  };

  const meetingLink = createdMeeting ? buildMeetingUrl(roomId, createdMeeting.streamCallId) : "";

  const markCopied = (key: string) => {
    setCopiedId(key);
    window.setTimeout(() => {
      setCopiedId((curr) => (curr === key ? null : curr));
    }, 1800);
  };

  const handleCopyUrl = async (url: string, key: string, label = "Meeting link copied.") => {
    const ok = await copyTextToClipboard(url);
    if (ok) {
      markCopied(key);
      toast({ title: label });
    } else {
      toast({ title: "Could not copy link. Please copy it manually." });
    }
  };

  const handleShareUrl = async (title: string, url: string, key: string) => {
    const outcome = await shareOrCopyMeetingLink({ title, url });
    if (outcome === "shared") {
      toast({ title: "Meeting link shared." });
    } else if (outcome === "copied") {
      markCopied(key);
      toast({ title: "Meeting link copied to clipboard." });
    } else if (outcome === "failed") {
      toast({ title: "Could not share meeting link." });
    }
  };

  const createMeeting = async (instant = false) => {
    if (isCreating) return;
    if (!effectiveUserId) {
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
        idempotencyKey: pendingIdempotencyKey,
      });
      const meeting = response.data.meeting;
      setCreatedMeeting(meeting);
      upsertLocalMeeting(meeting);

      if (instant) {
        toast({ title: "Meeting created! Share the link or join right away." });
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
    if (isRotatingInvite || !isAdmin) return;
    setIsRotatingInvite(true);
    try {
      const res = await axios.put<{ inviteCode: string }>(
        "/api/room?update=regenerate-invite",
        { id: roomId }
      );
      setRoom((prev) => ({ ...prev, inviteCode: res.data.inviteCode }));
      broadcastDataSync({ type: "room-updated", roomId });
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

  const closeCreationModal = () => {
    setMeetingState(undefined);
    setCreatedMeeting(null);
  };

  const nonAdminMembers = roomMembers.filter((m) => m.id !== room.admin);
  const approvedCount = nonAdminMembers.filter((m) => m.hasInviteAccess).length;

  return (
    <>
      {/* Live ongoing/instant meeting notification banner on Room Home */}
      {ongoingCalls.length > 0 && (
        <section
          aria-live="polite"
          className="mb-6 rounded-3xl border border-emerald-400/30 bg-gradient-to-r from-emerald-950/60 via-dark-1 to-dark-1 p-5 shadow-lg sm:p-6"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-emerald-300">
              <span className="relative flex size-2.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex size-2.5 rounded-full bg-emerald-400" />
              </span>
              <Radio size={13} />
              {ongoingCalls.length === 1
                ? "Live Meeting In Progress"
                : `${ongoingCalls.length} Live Meetings In Progress`}
            </div>
            <span className="text-xs text-slate-400">Synced live across room members</span>
          </div>

          <div className="flex flex-col gap-3">
            {ongoingCalls.map((live) => {
              const isCreator = Boolean(effectiveUserId && live.createdById === effectiveUserId);
              const hostLabel = isCreator
                ? "You"
                : live.createdBy?.name || live.createdBy?.email || "A team member";
              const liveUrl = buildMeetingUrl(roomId, live.streamCallId);
              const canEnd = canManageMeeting(live);
              const isEnding = endingCallId === live.streamCallId;
              const startTimeText = new Date(live.startsAt).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              });

              return (
                <div
                  key={live.id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-white/10 bg-dark-2/90 p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="truncate text-base font-bold text-white sm:text-lg">
                      {live.title}
                    </p>
                    <p className="text-xs text-slate-300 sm:text-sm">
                      <span className="font-semibold text-emerald-300">{hostLabel}</span>{" "}
                      {isCreator ? "started this meeting" : "invited the room to join"} · Started at{" "}
                      {startTimeText}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      onClick={() => router.push(`/room/${roomId}/meeting/${live.streamCallId}`)}
                      className="rounded-xl bg-emerald-400 px-4 font-semibold text-slate-950 hover:bg-emerald-300"
                    >
                      <Video size={16} className="mr-1.5" />
                      Join Now
                    </Button>
                    <Button
                      type="button"
                      onClick={() => void handleShareUrl(live.title, liveUrl, `share-${live.id}`)}
                      className="rounded-xl bg-dark-3 px-3.5 text-white hover:bg-dark-4"
                      title="Share meeting link"
                    >
                      <Share2 size={15} className="mr-1.5" />
                      Share
                    </Button>
                    <Button
                      type="button"
                      onClick={() => void handleCopyUrl(liveUrl, `copy-${live.id}`)}
                      className="rounded-xl bg-dark-3 px-3.5 text-white hover:bg-dark-4"
                      title="Copy meeting link"
                    >
                      {copiedId === `copy-${live.id}` ? (
                        <>
                          <Check size={15} className="mr-1.5 text-emerald-300" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy size={15} className="mr-1.5" />
                          Copy
                        </>
                      )}
                    </Button>
                    {canEnd && (
                      <Button
                        type="button"
                        disabled={isEnding}
                        onClick={async () => {
                          const ok = await endMeeting(live.streamCallId);
                          if (ok) toast({ title: "Meeting ended for everyone." });
                        }}
                        className="rounded-xl bg-red-600/90 px-3.5 text-white hover:bg-red-600"
                        title="End meeting for everyone"
                      >
                        <PhoneOff size={15} className="mr-1.5" />
                        {isEnding ? "Ending..." : "End"}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Room Hero */}
      <section className="rounded-3xl border border-white/5 bg-dark-1 p-5 sm:p-8">
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="text-xs font-medium uppercase tracking-widest text-slate-500">Room</p>
          <RefreshButton
            onRefresh={handleRefreshRoomPage}
            title="Refresh room details, invite access, meetings, and members"
          />
        </div>

        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0 flex-1 space-y-3">
            <h1 className="break-words text-3xl font-extrabold leading-tight sm:text-5xl">
              {room.name}
            </h1>
            {room.description && (
              <p className="max-w-xl break-words text-sm text-slate-400">{room.description}</p>
            )}

            {room.inviteCode && (
              <div className="w-full max-w-xl rounded-2xl border border-white/10 bg-dark-2/80 p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Invite Code
                    </span>
                    {!isAdmin && (
                      <span className="rounded-full bg-sky-400/15 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                        Shared by admin · View only
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        void copyTextToClipboard(room.inviteCode!);
                        markCopied("room-invite-code");
                        toast({ description: "Invite code copied." });
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-dark-3 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:bg-dark-4 hover:text-white"
                      title="Copy invite code"
                    >
                      {copiedId === "room-invite-code" ? (
                        <>
                          <Check size={12} className="text-emerald-300" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy size={12} /> Copy
                        </>
                      )}
                    </button>

                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          disabled={isRotatingInvite}
                          onClick={rotateInviteCode}
                          className="inline-flex items-center gap-1 rounded-lg bg-dark-3 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:bg-dark-4 hover:text-white disabled:opacity-50"
                          title="Generate a new invite code and invalidate the old one (Admin only)"
                        >
                          <RefreshCw
                            size={12}
                            className={isRotatingInvite ? "animate-spin" : ""}
                          />
                          Change Code
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsShareAccessOpen(true)}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-400/10 px-2.5 py-1 text-xs font-semibold text-sky-300 transition hover:bg-sky-400/20"
                          title="Approve selected members to view and copy the invite code"
                        >
                          <Users size={12} />
                          Share ({approvedCount})
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <code className="block w-full break-all rounded-xl bg-dark-3 px-3 py-2 font-mono text-xs leading-relaxed text-sky-400 sm:text-sm">
                  {room.inviteCode}
                </code>
              </div>
            )}
          </div>

          <div className="shrink-0 md:text-right">
            <p className="text-4xl font-bold tabular-nums sm:text-5xl">
              {now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}
            </p>
            <p className="mt-1 text-sm text-slate-400">
              {new Intl.DateTimeFormat("en-US", { dateStyle: "full" }).format(now)}
            </p>
          </div>
        </div>
      </section>

      {/* Quick actions */}
      <section className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <HomeCard
          primary
          img="/icons/add-meeting.svg"
          title="New Meeting"
          description="Start & share an instant call"
          disabled={isCreating}
          handleClick={() => {
            setCreatedMeeting(null);
            setPendingIdempotencyKey(crypto.randomUUID());
            setValues((v) => ({ ...v, description: "" }));
            setMeetingState("isInstantMeeting");
          }}
        />
        <HomeCard
          img="/icons/join-meeting.svg"
          title="Join Meeting"
          description="Open via a link"
          handleClick={() => setMeetingState("isJoiningMeeting")}
        />
        <HomeCard
          img="/icons/schedule.svg"
          title="Schedule"
          description="Plan a call for the room"
          handleClick={() => {
            setCreatedMeeting(null);
            setPendingIdempotencyKey(crypto.randomUUID());
            setValues((v) => ({
              ...v,
              dateTime: new Date(Date.now() + 15 * 60_000),
              description: "",
            }));
            setMeetingState("isScheduleMeeting");
          }}
        />
        <HomeCard
          img="/icons/recordings.svg"
          title="Recordings"
          description="Watch recorded sessions"
          handleClick={() => router.push(`/room/${roomId}/recordings`)}
        />
      </section>

      {/* Members */}
      <section className="mt-8">
        <MemberCore
          onInviteRotated={(newCode) => setRoom((prev) => ({ ...prev, inviteCode: newCode }))}
          onAdminTransferred={(newAdminId) => {
            setRoom((prev) => ({ ...prev, admin: newAdminId }));
            void fetchRoomDetails();
          }}
          onMembersLoaded={handleMembersLoaded}
          refreshSignal={memberRefreshSignal}
        />
      </section>

      {/* Admin Invite Code Sharing Approval Modal */}
      {isAdmin && (
        <Dialog open={isShareAccessOpen} onOpenChange={setIsShareAccessOpen}>
          <DialogContent className="border-white/10 bg-dark-1 text-white">
            <DialogHeader>
              <DialogTitle>Share Invite Code with Members</DialogTitle>
              <DialogDescription className="text-slate-400">
                Approve specific members to view and copy this room&apos;s invite code. Only you (the room admin) can rotate or change the code.
              </DialogDescription>
            </DialogHeader>

            <div className="mt-2 flex max-h-72 flex-col gap-2 overflow-y-auto pr-1">
              {nonAdminMembers.length > 0 ? (
                nonAdminMembers.map((member) => {
                  const approved = Boolean(member.hasInviteAccess);
                  const busy = togglingMemberId === member.id;
                  return (
                    <div
                      key={member.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-dark-2 px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">
                          {member.name || member.email}
                        </p>
                        {member.name && member.email && (
                          <p className="truncate text-xs text-slate-400">{member.email}</p>
                        )}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() => void handleToggleMemberInviteAccess(member)}
                        className={
                          approved
                            ? "h-8 shrink-0 border border-amber-400/30 bg-amber-500/15 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                            : "h-8 shrink-0 bg-sky-400 px-3 text-xs font-semibold text-slate-950 hover:bg-sky-500"
                        }
                      >
                        {approved ? (
                          <>
                            <ShieldOff size={13} className="mr-1.5" />
                            {busy ? "Revoking..." : "Revoke"}
                          </>
                        ) : (
                          <>
                            <KeyRound size={13} className="mr-1.5" />
                            {busy ? "Approving..." : "Approve"}
                          </>
                        )}
                      </Button>
                    </div>
                  );
                })
              ) : (
                <p className="rounded-xl bg-dark-2 p-4 text-center text-sm text-slate-400">
                  No other members have joined this room yet.
                </p>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Instant Meeting Creation & Link Sharing Modal */}
      {!createdMeeting ? (
        <MeetingModal
          isOpen={meetingState === "isInstantMeeting"}
          onClose={closeCreationModal}
          title="Start an Instant Meeting"
          buttonText={isCreating ? "Creating Meeting..." : "Create Meeting"}
          buttonDisabled={isCreating}
          handleClick={() => void createMeeting(true)}
        >
          <div className="flex flex-col gap-2.5">
            <label htmlFor="instant-meeting-title" className="text-sm text-slate-200">
              Meeting title <span className="text-xs text-slate-400">(optional)</span>
            </label>
            <Input
              id="instant-meeting-title"
              value={values.description}
              onChange={(event) => setValues({ ...values, description: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void createMeeting(true);
                }
              }}
              placeholder="Instant Meeting"
              maxLength={120}
              className="border-white/10 bg-dark-3 text-white placeholder:text-slate-500 focus-visible:ring-0"
            />
            <p className="text-xs text-slate-400">
              All room members will be notified immediately on their Home screen, and you&apos;ll get a shareable meeting link right away.
            </p>
          </div>
        </MeetingModal>
      ) : (
        <MeetingModal
          isOpen={meetingState === "isInstantMeeting"}
          onClose={closeCreationModal}
          title="Meeting Ready — Share & Join"
          className="text-center"
          image="/icons/checked.svg"
          hidePrimaryButton
        >
          <div className="flex flex-col gap-4">
            <p className="text-center text-sm text-slate-300">
              Room members have been notified live. Share the meeting link below or jump straight in:
            </p>

            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-dark-3 px-3 py-2.5">
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-sky-300">
                {meetingLink}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyUrl(meetingLink, "modal-instant-copy")}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-dark-4 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/15"
              >
                {copiedId === "modal-instant-copy" ? (
                  <>
                    <Check size={13} className="text-emerald-300" /> Copied
                  </>
                ) : (
                  <>
                    <Copy size={13} /> Copy
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Button
                type="button"
                onClick={() =>
                  void handleShareUrl(createdMeeting.title, meetingLink, "modal-instant-copy")
                }
                className="bg-dark-3 font-semibold text-white hover:bg-dark-4"
              >
                <Share2 size={16} className="mr-2" />
                Share Meeting Link
              </Button>
              <Button
                type="button"
                onClick={() => {
                  const target = `/room/${roomId}/meeting/${createdMeeting.streamCallId}`;
                  closeCreationModal();
                  router.push(target);
                }}
                className="bg-sky-400 font-semibold text-dark-2 hover:bg-sky-500"
              >
                <Video size={16} className="mr-2" />
                Join Meeting Now
              </Button>
            </div>
          </div>
        </MeetingModal>
      )}

      {/* Schedule Meeting Modal & Share Confirmation */}
      {!createdMeeting ? (
        <MeetingModal
          isOpen={meetingState === "isScheduleMeeting"}
          onClose={closeCreationModal}
          title="Schedule a Room Meeting"
          buttonText={isCreating ? "Scheduling..." : "Schedule Meeting"}
          buttonDisabled={isCreating}
          handleClick={() => void createMeeting(false)}
        >
          <div className="flex flex-col gap-3">
            <label htmlFor="meeting-title" className="text-sm text-slate-200">
              Meeting title / agenda
            </label>
            <Textarea
              id="meeting-title"
              value={values.description}
              onChange={(event) => setValues({ ...values, description: event.target.value })}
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
              className="w-full rounded-md border border-white/10 bg-dark-3 p-2.5 text-white focus:outline-none"
            />
          </div>
        </MeetingModal>
      ) : (
        <MeetingModal
          isOpen={meetingState === "isScheduleMeeting"}
          onClose={closeCreationModal}
          title="Meeting Scheduled"
          className="text-center"
          image="/icons/checked.svg"
          hidePrimaryButton
        >
          <div className="flex flex-col gap-4">
            <p className="text-center text-sm text-slate-300">
              Synced to Upcoming Meetings for everyone in this room. Share the direct link anytime:
            </p>

            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-dark-3 px-3 py-2.5">
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-sky-300">
                {meetingLink}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyUrl(meetingLink, "modal-schedule-copy")}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-dark-4 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/15"
              >
                {copiedId === "modal-schedule-copy" ? (
                  <>
                    <Check size={13} className="text-emerald-300" /> Copied
                  </>
                ) : (
                  <>
                    <Copy size={13} /> Copy
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Button
                type="button"
                onClick={() =>
                  void handleShareUrl(createdMeeting.title, meetingLink, "modal-schedule-copy")
                }
                className="bg-sky-400 font-semibold text-dark-2 hover:bg-sky-500"
              >
                <Share2 size={16} className="mr-2" />
                Share Meeting Link
              </Button>
              <Button
                type="button"
                onClick={closeCreationModal}
                className="bg-dark-3 font-semibold text-white hover:bg-dark-4"
              >
                Done
              </Button>
            </div>
          </div>
        </MeetingModal>
      )}

      {/* Join via Link Modal */}
      <MeetingModal
        isOpen={meetingState === "isJoiningMeeting"}
        onClose={() => setMeetingState(undefined)}
        title="Join a Meeting"
        className="text-center"
        buttonText="Join Meeting"
        handleClick={joinMeeting}
      >
        <div className="flex flex-col gap-2">
          <label htmlFor="meeting-link" className="text-sm text-slate-200">
            Meeting link
          </label>
          <Input
            id="meeting-link"
            value={values.link}
            onChange={(event) => setValues({ ...values, link: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                joinMeeting();
              }
            }}
            className="border-white/10 bg-dark-3 text-white focus-visible:ring-0"
          />
        </div>
      </MeetingModal>
    </>
  );
};

export default MeetingTypeList;
