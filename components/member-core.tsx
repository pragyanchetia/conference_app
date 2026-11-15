"use client";

import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { useParams, useRouter } from "next/navigation";
import { LogOut, ShieldCheck, UserCog, UserMinus } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { userType } from "@/components/data-for-lists/data-list";
import Loader from "./Loader";
import useUser from "@/hooks/useUser";
import { toast } from "./ui/use-toast";

const MemberCore = ({
  onInviteRotated,
  onAdminChanged,
}: {
  onInviteRotated?: (newCode: string | null) => void;
  onAdminChanged?: (newAdminId: string) => void;
}) => {
  const params = useParams();
  const router = useRouter();
  const roomId = Array.isArray(params.id) ? params.id[0] : String(params.id ?? "");
  const { user } = useUser();
  const [members, setMembers] = useState<userType[]>([]);
  const [adminId, setAdminId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadMembers = useCallback(async () => {
    if (!roomId) return;
    try {
      const response = await axios.get("/api/member", { params: { id: roomId } });
      setMembers(response.data.members);
      setAdminId(response.data.adminId);
    } catch (error: any) {
      toast({ description: error?.response?.data?.message || "Could not load room members." });
    } finally {
      setIsLoading(false);
    }
  }, [roomId]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const handleRemove = async (userId: string) => {
    try {
      const res = await axios.delete("/api/member", { params: { userId, id: roomId } });
      if (res.data?.inviteCode && onInviteRotated) {
        onInviteRotated(res.data.inviteCode);
      }
      await loadMembers();
      toast({ description: res.data?.message || "Member removed." });
    } catch (error: any) {
      toast({ description: error?.response?.data?.message || "Could not remove this member." });
    }
  };

  const handleSelfLeave = async () => {
    if (!user?.id) return;
    try {
      await axios.delete("/api/member", { params: { userId: user.id, id: roomId } });
      toast({ description: "You left the room." });
      router.push(`/user/${user.id}`);
      router.refresh();
    } catch (error: any) {
      toast({ description: error?.response?.data?.message || "Could not leave this room." });
    }
  };

  const handleMakeAdmin = async (userId: string) => {
    try {
      await axios.put("/api/member", { userId, id: roomId });
      await loadMembers();
      onAdminChanged?.(userId);
      onInviteRotated?.(null);
      router.refresh();
      toast({ description: "Room admin updated." });
    } catch (error: any) {
      toast({ description: error?.response?.data?.message || "Could not update the room admin." });
    }
  };

  if (isLoading) return <Loader />;

  const isCurrentUserAdmin = Boolean(user?.id && user.id === adminId);

  return (
    <div className="grid grid-rows-[auto_1fr] rounded-xl bg-dark-3">
      <div className="m-3 flex items-center justify-between rounded-xl bg-dark-2 px-4 py-2.5 text-sm font-semibold">
        <span>Members ({members.length})</span>
        {user?.id && !isCurrentUserAdmin && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleSelfLeave}
            className="h-7 px-2 text-xs text-red-300 hover:bg-red-950/50 hover:text-red-200"
          >
            <LogOut size={13} className="mr-1" /> Leave room
          </Button>
        )}
      </div>
      <div className="mx-3 mb-3 flex flex-col rounded-xl bg-dark-2 p-2">
        {members.map((member) => (
          <div
            key={member.id}
            className="my-1 flex items-center justify-between rounded-xl bg-dark-1 px-3 py-2.5 transition hover:bg-dark-4"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{member.name || member.email || "Confo member"}</p>
              {member.id === adminId && <span className="text-xs text-sky-300">Room admin</span>}
            </div>
            {isCurrentUserAdmin && member.id !== user?.id && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label={`Manage ${member.name || "member"}`}
                  className="rounded p-1.5 hover:bg-dark-3"
                >
                  <UserCog size={17} />
                </DropdownMenuTrigger>
                <DropdownMenuContent className="border-white/10 bg-dark-1 text-white">
                  <DropdownMenuLabel>Member settings</DropdownMenuLabel>
                  <DropdownMenuSeparator className="bg-white/10" />
                  <DropdownMenuItem
                    onClick={() => handleMakeAdmin(member.id)}
                    className="cursor-pointer focus:bg-dark-4 focus:text-white"
                  >
                    <ShieldCheck size={15} className="mr-2" /> Make admin
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => handleRemove(member.id)}
                    className="cursor-pointer text-red-300 focus:bg-dark-4 focus:text-red-300"
                  >
                    <UserMinus size={15} className="mr-2" /> Remove member
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        ))}
        {!members.length && <p className="p-4 text-sm text-slate-400">No members found.</p>}
      </div>
    </div>
  );
};

export default MemberCore;
