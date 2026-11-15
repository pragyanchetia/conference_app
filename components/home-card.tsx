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
  handleClick,
}: HomeCardProps) => {
  return (
    <button
      type="button"
      disabled={disabled}
      className={cn(
        "flex min-h-[190px] w-full cursor-pointer flex-col justify-between rounded-[14px] bg-orange-1 px-5 py-6 text-left transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-60",
        className
      )}
      onClick={handleClick}
    >
      <div className="flex-center glassmorphism size-12 rounded-[10px]">
        <Image src={img} alt={title} width={27} height={27} />
      </div>

      <div className="flex flex-col gap-1.5">
        <h2 className="text-xl font-bold text-white">{title}</h2>
        <p className="text-sm text-white/80">{description}</p>
      </div>
    </button>
  );
};

export default HomeCard;
