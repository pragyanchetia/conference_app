"use client";

import { useState } from "react";
import {
  CallControls,
  CallParticipantsList,
  CallingState,
  PaginatedGridLayout,
  SpeakerLayout,
  useCallStateHooks,
} from "@stream-io/video-react-sdk";
import { Copy, LayoutList, Users } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import Loader from "./Loader";
import EndCallButton from "./end-call-button";
import { cn } from "@/lib/utils";
import { toast } from "./ui/use-toast";

type CallLayoutType = "grid" | "speaker-left" | "speaker-right";

export interface MeetingProps {
  roomId: string;
  link: string;
  onleave: boolean;
  setOnLeave: (onleave: boolean) => void;
}

const MeetingRoom = ({ roomId, link, onleave, setOnLeave }: MeetingProps) => {
  const [layout, setLayout] = useState<CallLayoutType>("speaker-left");
  const [showParticipants, setShowParticipants] = useState(false);

  const { useCallCallingState } = useCallStateHooks();
  const callingState = useCallCallingState();

  if (callingState !== CallingState.JOINED) return <Loader />;

  const renderCallLayout = () => {
    switch (layout) {
      case "grid":
        return <PaginatedGridLayout />;
      case "speaker-right":
        return <SpeakerLayout participantsBarPosition="left" />;
      default:
        return <SpeakerLayout participantsBarPosition="right" />;
    }
  };

  return (
    <section className="relative flex h-[calc(100vh-5rem)] w-full flex-col justify-between overflow-hidden pt-4 text-white">
      <div className="mx-auto flex items-center gap-3 rounded-full bg-dark-1/90 px-4 py-2 text-xs sm:text-sm">
        <span className="max-w-[240px] truncate text-slate-300 sm:max-w-md">{link}</span>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(link);
            toast({ description: "Meeting link copied." });
          }}
          className="inline-flex items-center gap-1 rounded-full bg-sky-400/20 px-2.5 py-1 text-xs font-medium text-sky-300 hover:bg-sky-400/30"
        >
          <Copy size={13} /> Copy
        </button>
      </div>

      <div className="relative flex size-full items-center justify-center px-4 pb-20">
        <div className="flex size-full max-w-[1040px] items-center">{renderCallLayout()}</div>
        <div
          className={cn("ml-3 hidden h-[calc(100vh-12rem)]", {
            "show-block": showParticipants,
          })}
        >
          <CallParticipantsList onClose={() => setShowParticipants(false)} />
        </div>
      </div>

      <div className="fixed bottom-3 left-0 flex w-full flex-wrap items-center justify-center gap-4 px-4">
        <CallControls onLeave={() => setOnLeave(!onleave)} />

        <DropdownMenu>
          <div className="flex items-center">
            <DropdownMenuTrigger
              aria-label="Change call layout"
              className="cursor-pointer rounded-2xl bg-[#19232d] px-4 py-2.5 hover:bg-[#4c535b]"
            >
              <LayoutList size={20} className="text-white" />
            </DropdownMenuTrigger>
          </div>
          <DropdownMenuContent className="border-white/10 bg-dark-1 text-white">
            {["Grid", "Speaker-Left", "Speaker-Right"].map((item, index) => (
              <div key={item}>
                <DropdownMenuItem
                  className="cursor-pointer focus:bg-dark-4 focus:text-white"
                  onClick={() => setLayout(item.toLowerCase() as CallLayoutType)}
                >
                  {item}
                </DropdownMenuItem>
                {index < 2 && <DropdownMenuSeparator className="border-white/10" />}
              </div>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <button
          type="button"
          aria-label="Toggle participants list"
          onClick={() => setShowParticipants((prev) => !prev)}
          className="cursor-pointer rounded-2xl bg-[#19232d] px-4 py-2.5 hover:bg-[#4c535b]"
        >
          <Users size={20} className="text-white" />
        </button>

        <EndCallButton roomId={roomId} onleave={onleave} setOnLeave={setOnLeave} />
      </div>
    </section>
  );
};

export default MeetingRoom;
