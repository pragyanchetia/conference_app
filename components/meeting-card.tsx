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
      className={`flex min-h-[190px] w-full flex-col justify-between rounded-2xl border border-white/5 bg-dark-1 p-5 ${
        isPreviousMeeting
          ? "cursor-pointer transition hover:border-sky-400/40 hover:bg-dark-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          : ""
      }`}
    >
      <article className="flex flex-col gap-4">
        <div className="flex size-10 items-center justify-center rounded-xl bg-dark-3">
          <Image src={icon} alt="" width={22} height={22} />
        </div>
        <div className="flex flex-col gap-1">
          <h2 className="line-clamp-1 text-lg font-bold text-white">{title}</h2>
          <p className="text-sm text-slate-400">{date}</p>
          {subtitle && <p className="line-clamp-2 text-xs text-slate-500">{subtitle}</p>}
        </div>
      </article>
      <article className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/5 pt-4">
        {isPreviousMeeting ? (
          <>
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Completed
            </span>
            <span className="text-sm font-semibold text-sky-400">View details →</span>
          </>
        ) : (
          <>
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Room members invited
            </span>
            <div className="flex gap-2">
              <Button
                onClick={handleClick}
                className="rounded-xl bg-sky-400 px-5 font-semibold text-dark-2 hover:bg-sky-500"
              >
                {buttonIcon1 && (
                  <Image src={buttonIcon1} alt="" width={16} height={16} className="mr-1.5 brightness-0" />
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
                className="rounded-xl bg-dark-3 px-4 text-white hover:bg-dark-4"
              >
                <Image src="/icons/copy.svg" alt="" width={16} height={16} className="mr-1.5" />
                Copy
              </Button>
            </div>
          </>
        )}
      </article>
    </section>
  );
};

export default MeetingCard;
