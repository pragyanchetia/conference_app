"use client";

import Image from "next/image";
import { cn } from "@/lib/utils";
import { HomeCardProps } from "./data-for-lists/data-list";

const HomeCard = ({
  className,
  img,
  title,
  description,
  disabled,
  primary,
  handleClick,
}: HomeCardProps) => {
  return (
    <button
      type="button"
      disabled={disabled}
      className={cn(
        "flex min-h-[150px] w-full cursor-pointer flex-col justify-between rounded-2xl p-5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-60",
        primary
          ? "bg-sky-400 text-dark-2 hover:bg-sky-500"
          : "bg-dark-1 text-white hover:bg-dark-3",
        className
      )}
      onClick={handleClick}
    >
      <div
        className={cn(
          "flex size-11 items-center justify-center rounded-xl",
          primary ? "bg-dark-2/15" : "bg-dark-3"
        )}
      >
        <Image
          src={img}
          alt=""
          width={24}
          height={24}
          className={cn({ "brightness-0": primary })}
        />
      </div>

      <div className="flex flex-col gap-1">
        <h2 className="text-base font-bold">{title}</h2>
        <p className={cn("text-xs", primary ? "text-dark-2/70" : "text-slate-400")}>
          {description}
        </p>
      </div>
    </button>
  );
};

export default HomeCard;
