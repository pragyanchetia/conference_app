"use client";

import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { useParams, useRouter } from "next/navigation";
import { Crown, KeyRound, LogOut, ShieldOff, UserCog, UserMinus } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import RefreshButton from "@/components/refresh-button";
import { userType } from "@/components/data-for-lists/data-list";
import useUser from "@/hooks/useUser";
import { broadcastDataSync, subscribeDataSync } from "@/lib/share-meeting";
import { toast } from "./ui/use-toast";

const MemberCore = ({
  onInviteRotated,
  onAdminTransferred,
  onMembersLoaded,
  refreshSignal = 0,
}: {
  onInviteRotated?: (newCode: string | null) => void;
  onAdminTransferred?: (newAdminId: string) => void;
  onMembersLoaded?: (members: userType[], adminId: string | null) => void;
  refreshSignal?: number;
}) => {
  const params = useParams();
  const router = useRouter();
  const roomId = Array.isArray(params.id) ? params.id[0] : String(params.id ?? "");
  const { user } = useUser();
  const [members, setMembers] = useState<userType[]>([]);
  const [adminId, setAdminId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [updatingAccessUserId, setUpdatingAccessUserId] = useState<string | null>(null);

  const loadMembers = useCallback(async () => {
    if (!roomId) return;
    try {
      const response = await axios.get<{ members: userType[]; adminId: string | null }>(
        "/api/member",
        { params: { id: roomId, _t: Date.now() } }
      );
      const nextMembers = response.data.members || [];
      const nextAdmin = response.data.adminId ?? null;
      setMembers(nextMembers);
      setAdminId(nextAdmin);
      onMembersLoaded?.(nextMembers, nextAdmin);
    } catch (error: any) {
      toast({ description: error?.response?.data?.message || "Could not load room members." });
    } finally {
      setIsLoading(false);
    }
  }, [onMembersLoaded, roomId]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers, refreshSignal]);

  useEffect(() => {
    return subscribeDataSync((msg) => {
      if (!msg.roomId || msg.roomId === roomId) {
        void loadMembers();
      }
    });
  }, [loadMembers, roomId]);

  const handleRemove = async (userId: string) => {
    try {
      const res = await axios.delete("/api/member", { params: { userId, id: roomId } });
      if (res.data?.inviteCode && onInviteRotated) {
        onInviteRotated(res.data.inviteCode);
      }
      await loadMembers();
      broadcastDataSync({ type: "members-changed", roomId });
      toast({ description: res.data?.message || "Member removed." });
    } catch (error: any) {
      toast({ description: error?.response?.data?.message || "Could not remove this member." });
    }
  };

  const handleToggleInviteAccess = async (member: userType) => {
    if (updatingAccessUserId) return;
    const nextApproved = !member.hasInviteAccess;
    setUpdatingAccessUserId(member.id);
    try {
      const res = await axios.patch("/api/member", {
        id: roomId,
        userId: member.id,
        approved: nextApproved,
      });
      await loadMembers();
      broadcastDataSync({ type: "members-changed", roomId });
      toast({
        description:
          res.data?.message ||
          (nextApproved
            ? "Invite code shared with member."
            : "Invite code access revoked."),
      });
    } catch (error: any) {
      toast({
        description:
          error?.response?.data?.message || "Could not update invite code access.",
      });
    } finally {
      setUpdatingAccessUserId(null);
    }
  };

  const handleTransferAdmin = async (member: userType) => {
    if (updatingAccessUserId) return;
    const label = member.name || member.email || "this member";
    const confirmed = window.confirm(
      `Transfer room admin ownership to ${label}? You will become a regular member.`
    );
    if (!confirmed) return;

    setUpdatingAccessUserId(member.id);
    try {
      const res = await axios.patch("/api/member", {
        id: roomId,
        userId: member.id,
        action: "transfer-admin",
      });
      setAdminId(member.id);
      onAdminTransferred?.(member.id);
      await loadMembers();
      broadcastDataSync({ type: "room-updated", roomId });
      broadcastDataSync({ type: "members-changed", roomId });
      router.refresh();
      toast({
        description: res.data?.message || `Admin ownership transferred to ${label}.`,
      });
    } catch (error: any) {
      toast({
        description: error?.response?.data?.message || "Could not transfer admin ownership.",
      });
    } finally {
      setUpdatingAccessUserId(null);
    }
  };

  const handleSelfLeave = async () => {
    if (!user?.id) return;
    try {
      await axios.delete("/api/member", { params: { userId: user.id, id: roomId } });
      broadcastDataSync({ type: "rooms-changed", roomId });
      toast({ description: "You left the room." });
      router.push(`/user/${user.id}`);
      router.refresh();
    } catch (error: any) {
      toast({ description: error?.response?.data?.message || "Could not leave this room." });
    }
  };

  if (isLoading) {
    return (
      <p className="rounded-2xl bg-dark-1 p-6 text-sm text-slate-400">Loading members...</p>
    );
  }

  const isCurrentUserAdmin = Boolean(user?.id && user.id === adminId);

  return (
    <div className="rounded-2xl border border-white/5 bg-dark-1">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 text-base font-semibold">
        <span>Members ({members.length})</span>
        <div className="flex items-center gap-2">
          <RefreshButton onRefresh={loadMembers} title="Refresh room members" />
          {user?.id && !isCurrentUserAdmin && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleSelfLeave}
              className="h-8 px-2.5 text-xs text-red-300 hover:bg-red-950/50 hover:text-red-200"
            >
              <LogOut size={13} className="mr-1" /> Leave room
            </Button>
          )}
        </div>
      </div>
      <div className="grid gap-2 p-3 pt-0 sm:grid-cols-2">
        {members.map((member) => {
          const isMemberAdmin = member.id === adminId;
          const isApprovedForInvite = Boolean(!isMemberAdmin && member.hasInviteAccess);
          return (
            <div
              key={member.id}
              className="flex items-center justify-between gap-2 rounded-xl bg-dark-3 px-3 py-2.5 transition hover:bg-dark-4"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {member.name || member.email || "Confo member"}
                </p>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                  {isMemberAdmin && (
                    <span className="text-xs font-medium text-sky-300">Room admin</span>
                  )}
                  {isApprovedForInvite && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-sky-400/15 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                      <KeyRound size={10} /> Invite code shared
                    </span>
                  )}
                </div>
              </div>
              {isCurrentUserAdmin && member.id !== user?.id && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    aria-label={`Manage ${member.name || "member"}`}
                    className="shrink-0 rounded p-1.5 hover:bg-dark-3"
                  >
                    <UserCog size={17} />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent className="border-white/10 bg-dark-1 text-white">
                    <DropdownMenuLabel>Member settings</DropdownMenuLabel>
                    <DropdownMenuSeparator className="bg-white/10" />
                    <DropdownMenuItem
                      disabled={updatingAccessUserId === member.id}
                      onClick={() => void handleToggleInviteAccess(member)}
                      className="cursor-pointer focus:bg-dark-4 focus:text-white"
                    >
                      {isApprovedForInvite ? (
                        <>
                          <ShieldOff size={15} className="mr-2 text-amber-300" />
                          Revoke invite code access
                        </>
                      ) : (
                        <>
                          <KeyRound size={15} className="mr-2 text-sky-300" />
                          Approve invite code access
                        </>
                      )}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={updatingAccessUserId === member.id}
                      onClick={() => void handleTransferAdmin(member)}
                      className="cursor-pointer focus:bg-dark-4 focus:text-white"
                    >
                      <Crown size={15} className="mr-2 text-amber-300" />
                      Transfer admin ownership
                    </DropdownMenuItem>
                    <DropdownMenuSeparator className="bg-white/10" />
                    <DropdownMenuItem
                      onClick={() => void handleRemove(member.id)}
                      className="cursor-pointer text-red-300 focus:bg-dark-4 focus:text-red-300"
                    >
                      <UserMinus size={15} className="mr-2" /> Remove member
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          );
        })}
        {!members.length && <p className="p-4 text-sm text-slate-400">No members found.</p>}
      </div>
    </div>
  );
};

export default MemberCore;
