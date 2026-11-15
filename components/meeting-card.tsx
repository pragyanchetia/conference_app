"use client";

import Image from "next/image";
import { Button } from "./ui/button";
import { useToast } from "./ui/use-toast";
import { MeetingCardProps } from "./data-for-lists/data-list";

const MeetingCard = ({
  icon,
  title,
  date,
  subtitle,
  isPreviousMeeting,
  buttonIcon1,
  handleClick,
  link,
  buttonText,
}: MeetingCardProps) => {
  const { toast } = useToast();

  return (
    <section className="flex min-h-[210px] w-full flex-col justify-between rounded-[14px] border border-white/5 bg-dark-1 px-5 py-6">
      <article className="flex flex-col gap-4">
        <Image src={icon} alt="meeting status" width={26} height={26} />
        <div className="flex flex-col gap-1.5">
          <h2 className="line-clamp-1 text-xl font-bold text-white">{title}</h2>
          <p className="text-sm text-slate-300">{date}</p>
          {subtitle && <p className="line-clamp-2 text-xs text-slate-400">{subtitle}</p>}
        </div>
      </article>
      <article className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/5 pt-4">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-400">
          {isPreviousMeeting ? "Completed session" : "Room members invited"}
        </span>
        {!isPreviousMeeting && (
          <div className="flex gap-2">
            <Button onClick={handleClick} className="rounded bg-blue-1 px-5 text-white hover:bg-blue-600">
              {buttonIcon1 && (
                <Image src={buttonIcon1} alt="" width={18} height={18} className="mr-1.5" />
              )}
              {buttonText}
            </Button>
            <Button
              type="button"
              onClick={() => {
                const fullUrl =
                  link.startsWith("http://") || link.startsWith("https://")
                    ? link
                    : `${window.location.origin}${link}`;
                void navigator.clipboard.writeText(fullUrl);
                toast({ title: "Link copied to clipboard" });
              }}
              className="bg-dark-3 px-4 text-white hover:bg-dark-4"
            >
              <Image src="/icons/copy.svg" alt="" width={18} height={18} className="mr-1.5" />
              Copy Link
            </Button>
          </div>
        )}
      </article>
    </section>
  );
};

export default MeetingCard;
