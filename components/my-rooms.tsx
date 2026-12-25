"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { useRouter } from "next/navigation";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { meetingRecordType, roomType } from "@/components/data-for-lists/data-list";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import RefreshButton from "./refresh-button";
import {
  Copy,
  LogOut,
  Pencil,
  Radio,
  Search,
  Settings,
  Share2,
  Trash2,
  Users,
  Video,
} from "lucide-react";
import UpdateRoomForm from "./forms/update-room-form";
import { ToastAction } from "./ui/toast";
import { toast } from "./ui/use-toast";
import {
  broadcastDataSync,
  buildMeetingUrl,
  copyTextToClipboard,
  shareOrCopyMeetingLink,
  subscribeDataSync,
  subscribeRoomSync,
} from "@/lib/share-meeting";

const MyRooms = ({
  initialRooms,
  currentUserId,
}: {
  initialRooms: roomType[];
  currentUserId: string;
}) => {
  const router = useRouter();
  const [rooms, setRooms] = useState<roomType[]>(initialRooms);
  const [activeMeetings, setActiveMeetings] = useState<meetingRecordType[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [editingRoom, setEditingRoom] = useState<roomType | null>(null);
  const [deletingRoom, setDeletingRoom] = useState<roomType | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const initializedRef = useRef(false);
  const notifiedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setRooms(initialRooms);
  }, [initialRooms]);

  const fetchRooms = useCallback(async (showError = false) => {
    try {
      const res = await axios.get<roomType[]>("/api/room", {
        params: { _t: Date.now() },
      });
      if (Array.isArray(res.data)) {
        setRooms(res.data);
      }
    } catch (error: any) {
      if (showError) {
        toast({
          description: error?.response?.data?.message || "Could not refresh rooms.",
        });
      }
    }
  }, []);

  const fetchActiveMeetings = useCallback(async () => {
    try {
      const res = await axios.get<{ meetings: meetingRecordType[] }>("/api/meeting", {
        params: { scope: "active", _t: Date.now() },
      });
      const fetched = res.data.meetings || [];

      if (!initializedRef.current) {
        for (const m of fetched) notifiedIdsRef.current.add(m.streamCallId);
        initializedRef.current = true;
      } else {
        for (const m of fetched) {
          if (!notifiedIdsRef.current.has(m.streamCallId) && m.createdById !== currentUserId) {
            notifiedIdsRef.current.add(m.streamCallId);
            const hostName =
              m.createdBy?.name || m.createdBy?.email || "A team member";
            const roomLabel = m.room?.name ? ` in ${m.room.name}` : "";
            const target = `/room/${m.roomId}/meeting/${m.streamCallId}`;
            toast({
              title: `${hostName} started a meeting${roomLabel}`,
              description: m.title,
              action: (
                <ToastAction
                  altText="Join live meeting"
                  onClick={() => router.push(target)}
                  className="border-sky-400/40 bg-sky-400 font-semibold text-dark-2 hover:bg-sky-300"
                >
                  Join Now
                </ToastAction>
              ),
            });
          }
        }
      }

      setActiveMeetings(fetched);
    } catch {
      // Non-fatal background sync
    }
  }, [currentUserId, router]);

  const handleManualRefresh = useCallback(async () => {
    await Promise.all([fetchRooms(true), fetchActiveMeetings()]);
  }, [fetchActiveMeetings, fetchRooms]);

  useEffect(() => {
    void fetchActiveMeetings();

    const interval = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void fetchActiveMeetings();
      }
    }, 30_000);

    const onFocus = () => {
      void fetchRooms(false);
      void fetchActiveMeetings();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void fetchRooms(false);
        void fetchActiveMeetings();
      }
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    const unsubscribeMeetings = subscribeRoomSync(() => void fetchActiveMeetings());
    const unsubscribeData = subscribeDataSync(() => {
      void fetchRooms(false);
      void fetchActiveMeetings();
    });

    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      unsubscribeMeetings();
      unsubscribeData();
    };
  }, [fetchActiveMeetings, fetchRooms]);

  const liveCountByRoom = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of activeMeetings) {
      map.set(m.roomId, (map.get(m.roomId) || 0) + 1);
    }
    return map;
  }, [activeMeetings]);

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        (r.description && r.description.toLowerCase().includes(q))
    );
  }, [rooms, searchQuery]);

  const handleDelete = async (roomId: string) => {
    setIsDeleting(true);
    try {
      await axios.delete("/api/room", { params: { id: roomId } });
      setRooms((prev) => prev.filter((r) => r.id !== roomId));
      setActiveMeetings((prev) => prev.filter((m) => m.roomId !== roomId));
      setDeletingRoom(null);
      broadcastDataSync({ type: "rooms-changed", roomId });
      toast({ description: "Room deleted." });
    } catch (error: any) {
      toast({ description: error?.response?.data?.message || "Could not delete the room." });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleLeaveRoom = async (roomId: string) => {
    try {
      await axios.delete("/api/member", { params: { id: roomId, userId: currentUserId } });
      setRooms((prev) => prev.filter((r) => r.id !== roomId));
      setActiveMeetings((prev) => prev.filter((m) => m.roomId !== roomId));
      broadcastDataSync({ type: "rooms-changed", roomId });
      toast({ description: "You left the room." });
    } catch (error: any) {
      toast({ description: error?.response?.data?.message || "Could not leave the room." });
    }
  };

  return (
    <div className="flex h-full flex-col gap-4">
      {activeMeetings.length > 0 && (
        <section
          aria-live="polite"
          className="rounded-xl border border-emerald-400/30 bg-gradient-to-r from-emerald-950/60 via-dark-1 to-dark-1 p-4"
        >
          <div className="mb-2.5 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
            </span>
            <Radio size={13} />
            Ongoing Meetings Across Your Rooms ({activeMeetings.length})
          </div>
          <div className="flex flex-col gap-2">
            {activeMeetings.map((m) => {
              const hostName =
                m.createdById === currentUserId
                  ? "You"
                  : m.createdBy?.name || m.createdBy?.email || "Team member";
              const url = buildMeetingUrl(m.roomId, m.streamCallId);
              return (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-dark-2/90 p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-white">{m.title}</p>
                    <p className="truncate text-xs text-slate-300">
                      Room:{" "}
                      <span className="font-semibold text-sky-300">
                        {m.room?.name || "Room"}
                      </span>{" "}
                      · Host: <span className="text-emerald-300">{hostName}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => router.push(`/room/${m.roomId}/meeting/${m.streamCallId}`)}
                      className="h-8 rounded-lg bg-emerald-400 px-3 text-xs font-semibold text-slate-950 hover:bg-emerald-300"
                    >
                      <Video size={13} className="mr-1" /> Join
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={async () => {
                        const outcome = await shareOrCopyMeetingLink({ title: m.title, url });
                        if (outcome === "shared") toast({ title: "Meeting link shared." });
                        else if (outcome === "copied") toast({ title: "Meeting link copied." });
                      }}
                      className="h-8 rounded-lg bg-dark-3 px-2.5 text-xs text-white hover:bg-dark-4"
                    >
                      <Share2 size={13} className="mr-1" /> Share
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="flex h-full flex-col rounded-xl border border-white/5 bg-dark-1 p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold uppercase tracking-wide text-white">
              My Rooms ({rooms.length})
            </h2>
            <RefreshButton
              onRefresh={handleManualRefresh}
              className="sm:hidden"
              title="Refresh rooms and live meetings"
            />
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="relative flex-1 sm:w-56">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search rooms"
                placeholder="Search rooms..."
                className="h-9 border-white/10 bg-dark-3 pl-9 text-sm text-white placeholder:text-slate-400 focus-visible:ring-1 focus-visible:ring-sky-400"
              />
            </div>
            <RefreshButton
              onRefresh={handleManualRefresh}
              className="hidden h-9 sm:inline-flex"
              title="Refresh rooms and live meetings"
            />
          </div>
        </div>

        <div className="flex max-h-[52vh] flex-1 flex-col gap-2.5 overflow-y-auto pr-1">
          {filteredRooms.length > 0 ? (
            filteredRooms.map((room) => {
              const isAdmin = room.admin === currentUserId;
              const liveInRoom = liveCountByRoom.get(room.id) || 0;
              return (
                <div
                  key={room.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-dark-2 p-3.5 transition hover:border-sky-400/30 hover:bg-dark-3"
                >
                  <button
                    type="button"
                    onClick={() => router.push(`/room/${room.id}`)}
                    className="flex min-w-0 flex-1 flex-col items-start text-left"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-base font-bold text-white">{room.name}</span>
                      {liveInRoom > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                          <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" />
                          {liveInRoom} Live
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          isAdmin
                            ? "bg-sky-400/20 text-sky-300"
                            : "bg-slate-700/60 text-slate-300"
                        }`}
                      >
                        {isAdmin ? "Admin" : "Member"}
                      </span>
                      {typeof room.memberCount === "number" && (
                        <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                          <Users size={12} /> {room.memberCount}
                        </span>
                      )}
                    </div>
                    {room.description && (
                      <span className="mt-1 line-clamp-1 text-xs text-slate-400">
                        {room.description}
                      </span>
                    )}
                  </button>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {room.inviteCode && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        title={
                          isAdmin
                            ? "Copy room invite code"
                            : "Copy invite code (shared by admin)"
                        }
                        onClick={() => {
                          void copyTextToClipboard(room.inviteCode!);
                          toast({ description: "Invite code copied." });
                        }}
                        className="h-8 px-2 text-xs text-emerald-300 hover:bg-dark-4 hover:text-emerald-200"
                      >
                        <Copy size={14} className="mr-1" /> Invite
                      </Button>
                    )}

                    <DropdownMenu>
                      <DropdownMenuTrigger
                        aria-label={`Options for ${room.name}`}
                        className="rounded-lg p-2 text-slate-300 hover:bg-dark-4 hover:text-white focus:outline-none"
                      >
                        <Settings size={18} />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent className="border-white/10 bg-dark-1 text-white">
                        <DropdownMenuLabel>Room Actions</DropdownMenuLabel>
                        <DropdownMenuSeparator className="bg-white/10" />
                        {isAdmin ? (
                          <>
                            <DropdownMenuItem
                              onClick={() => setEditingRoom(room)}
                              className="cursor-pointer focus:bg-dark-4 focus:text-white"
                            >
                              <Pencil size={15} className="mr-2" /> Edit details
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => setDeletingRoom(room)}
                              className="cursor-pointer text-red-300 focus:bg-dark-4 focus:text-red-300"
                            >
                              <Trash2 size={15} className="mr-2" /> Delete room
                            </DropdownMenuItem>
                          </>
                        ) : (
                          <DropdownMenuItem
                            onClick={() => handleLeaveRoom(room.id)}
                            className="cursor-pointer text-red-300 focus:bg-dark-4 focus:text-red-300"
                          >
                            <LogOut size={15} className="mr-2" /> Leave room
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="flex flex-col items-center justify-center rounded-xl bg-dark-2 py-12 text-center">
              <p className="text-sm font-medium text-slate-300">
                {searchQuery
                  ? "No rooms match your search."
                  : "You are not a member of any room yet."}
              </p>
              {!searchQuery && (
                <p className="mt-1 text-xs text-slate-400">
                  Create a new room or paste an invite code on the left to get started.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Edit Room Dialog */}
        <Dialog open={Boolean(editingRoom)} onOpenChange={(open) => !open && setEditingRoom(null)}>
          <DialogContent className="border-white/10 bg-dark-1 text-white">
            <DialogHeader>
              <DialogTitle>Edit Room Details</DialogTitle>
              <DialogDescription className="text-slate-400">
                Update the display name and description for this conference room.
              </DialogDescription>
            </DialogHeader>
            {editingRoom && (
              <UpdateRoomForm
                room={editingRoom}
                onSuccess={() => {
                  setEditingRoom(null);
                  void fetchRooms(false);
                }}
              />
            )}
          </DialogContent>
        </Dialog>

        {/* Delete Confirmation Dialog */}
        <Dialog
          open={Boolean(deletingRoom)}
          onOpenChange={(open) => !open && setDeletingRoom(null)}
        >
          <DialogContent className="border-white/10 bg-dark-1 text-white">
            <DialogHeader>
              <DialogTitle>Delete &ldquo;{deletingRoom?.name}&rdquo;?</DialogTitle>
              <DialogDescription className="text-slate-400">
                This will permanently delete the room, remove all members, and clean up its scheduled meetings. This action cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeletingRoom(null)}
                className="border-white/15 bg-dark-3 text-white hover:bg-dark-4 hover:text-white"
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={isDeleting}
                onClick={() => deletingRoom && handleDelete(deletingRoom.id)}
                className="bg-red-600 text-white hover:bg-red-700"
              >
                {isDeleting ? "Deleting..." : "Yes, Delete Room"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
};

export default MyRooms;
