"use client";

import { useState } from "react";
import Image from "next/image";
import { Check, Copy, PhoneOff, Share2 } from "lucide-react";
import { Button } from "./ui/button";
import { useToast } from "./ui/use-toast";
import { MeetingCardProps } from "./data-for-lists/data-list";
import { copyTextToClipboard, shareOrCopyMeetingLink } from "@/lib/share-meeting";

const MeetingCard = ({
  icon,
  title,
  date,
  subtitle,
  hostName,
  isPreviousMeeting,
  isOngoingMeeting,
  canEndMeeting,
  isEndingMeeting,
  onEndMeeting,
  buttonIcon1,
  handleClick,
  link,
  buttonText,
}: MeetingCardProps) => {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  const resolveFullUrl = () => {
    if (link.startsWith("http://") || link.startsWith("https://")) return link;
    if (typeof window === "undefined") return link;
    return `${window.location.origin}${link}`;
  };

  const clickableProps = isPreviousMeeting
    ? {
        role: "button" as const,
        tabIndex: 0,
        onClick: handleClick,
        onKeyDown: (event: React.KeyboardEvent) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            handleClick();
          }
        },
      }
    : {};

  return (
    <section
      {...clickableProps}
      className={`flex min-h-[195px] w-full flex-col justify-between rounded-2xl border p-5 ${
        isOngoingMeeting
          ? "border-emerald-400/30 bg-gradient-to-br from-emerald-950/35 via-dark-1 to-dark-1"
          : "border-white/5 bg-dark-1"
      } ${
        isPreviousMeeting
          ? "cursor-pointer transition hover:border-sky-400/40 hover:bg-dark-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          : ""
      }`}
    >
      <article className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex size-10 items-center justify-center rounded-xl bg-dark-3">
            <Image src={icon} alt="" width={22} height={22} />
          </div>
          {isOngoingMeeting && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
              </span>
              Live now
            </span>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <h2 className="line-clamp-1 text-lg font-bold text-white">{title}</h2>
          <p className="text-sm text-slate-400">
            {isOngoingMeeting ? `Started: ${date}` : date}
          </p>
          {hostName && (
            <p className="text-xs text-slate-400">
              Host: <span className="font-medium text-slate-200">{hostName}</span>
            </p>
          )}
          {subtitle && <p className="line-clamp-2 text-xs text-slate-500">{subtitle}</p>}
        </div>
      </article>
      <article className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/5 pt-4">
        {isPreviousMeeting ? (
          <>
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Ended by host
            </span>
            <span className="text-sm font-semibold text-sky-400">View details →</span>
          </>
        ) : (
          <>
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
              {isOngoingMeeting ? "In progress" : "Room members invited"}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                onClick={handleClick}
                className={`rounded-xl px-4 font-semibold ${
                  isOngoingMeeting
                    ? "bg-emerald-400 text-slate-950 hover:bg-emerald-300"
                    : "bg-sky-400 text-dark-2 hover:bg-sky-500"
                }`}
              >
                {buttonIcon1 && (
                  <Image
                    src={buttonIcon1}
                    alt=""
                    width={16}
                    height={16}
                    className="mr-1.5 brightness-0"
                  />
                )}
                {buttonText}
              </Button>
              <Button
                type="button"
                onClick={async () => {
                  const fullUrl = resolveFullUrl();
                  const outcome = await shareOrCopyMeetingLink({ title, url: fullUrl });
                  if (outcome === "shared") {
                    toast({ title: "Meeting link shared" });
                  } else if (outcome === "copied") {
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1600);
                    toast({ title: "Link copied to clipboard" });
                  }
                }}
                className="rounded-xl bg-dark-3 px-3 text-white hover:bg-dark-4"
                title="Share link"
              >
                <Share2 size={15} className="mr-1.5" />
                Share
              </Button>
              <Button
                type="button"
                onClick={async () => {
                  const fullUrl = resolveFullUrl();
                  const ok = await copyTextToClipboard(fullUrl);
                  if (ok) {
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1600);
                    toast({ title: "Link copied to clipboard" });
                  }
                }}
                className="rounded-xl bg-dark-3 px-3 text-white hover:bg-dark-4"
                title="Copy link"
              >
                {copied ? (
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
              {isOngoingMeeting && canEndMeeting && onEndMeeting && (
                <Button
                  type="button"
                  disabled={isEndingMeeting}
                  onClick={onEndMeeting}
                  className="rounded-xl bg-red-600/90 px-3 text-white hover:bg-red-600"
                  title="End meeting for everyone"
                >
                  <PhoneOff size={15} className="mr-1.5" />
                  {isEndingMeeting ? "Ending..." : "End"}
                </Button>
              )}
            </div>
          </>
        )}
      </article>
    </section>
  );
};

export default MeetingCard;
