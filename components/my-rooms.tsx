"use client";

import { useEffect, useMemo, useState } from "react";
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
import { roomType } from "@/components/data-for-lists/data-list";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Copy, LogOut, Pencil, Search, Settings, Trash2, Users } from "lucide-react";
import UpdateRoomForm from "./forms/update-room-form";
import { toast } from "./ui/use-toast";

const MyRooms = ({
  initialRooms,
  currentUserId,
}: {
  initialRooms: roomType[];
  currentUserId: string;
}) => {
  const router = useRouter();
  const [rooms, setRooms] = useState<roomType[]>(initialRooms);
  const [searchQuery, setSearchQuery] = useState("");
  const [editingRoom, setEditingRoom] = useState<roomType | null>(null);
  const [deletingRoom, setDeletingRoom] = useState<roomType | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    setRooms(initialRooms);
  }, [initialRooms]);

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
      setDeletingRoom(null);
      toast({ description: "Room deleted." });
      router.refresh();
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
      toast({ description: "You left the room." });
      router.refresh();
    } catch (error: any) {
      toast({ description: error?.response?.data?.message || "Could not leave the room." });
    }
  };

  return (
    <div className="flex h-full flex-col rounded-xl border border-white/5 bg-dark-1 p-5">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-lg font-bold uppercase tracking-wide text-white">
          My Rooms ({rooms.length})
        </h2>
        <div className="relative w-full sm:w-64">
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search rooms..."
            className="h-9 border-white/10 bg-dark-3 pl-9 text-sm text-white placeholder:text-slate-400 focus-visible:ring-1 focus-visible:ring-sky-400"
          />
        </div>
      </div>

      <div className="flex max-h-[52vh] flex-1 flex-col gap-2.5 overflow-y-auto pr-1">
        {filteredRooms.length > 0 ? (
          filteredRooms.map((room) => {
            const isAdmin = room.admin === currentUserId;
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

                <div className="flex items-center gap-1.5">
                  {isAdmin && room.inviteCode && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      title="Copy admin invite code"
                      onClick={() => {
                        void navigator.clipboard.writeText(room.inviteCode!);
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

      {/* Edit Room Dialog (placed cleanly outside DropdownMenu with valid HTML semantics) */}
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
              onSuccess={() => setEditingRoom(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={Boolean(deletingRoom)} onOpenChange={(open) => !open && setDeletingRoom(null)}>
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
  );
};

export default MyRooms;
