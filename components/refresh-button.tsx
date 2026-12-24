"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface RefreshButtonProps {
  onRefresh: () => Promise<unknown> | void;
  isRefreshing?: boolean;
  label?: string;
  className?: string;
  title?: string;
}

const RefreshButton = ({
  onRefresh,
  isRefreshing = false,
  label = "Refresh",
  className,
  title = "Fetch latest updates from database",
}: RefreshButtonProps) => {
  const [internalLoading, setInternalLoading] = useState(false);
  const spinning = isRefreshing || internalLoading;

  const handleClick = async () => {
    if (spinning) return;
    setInternalLoading(true);
    const minSpin = new Promise((resolve) => setTimeout(resolve, 350));
    try {
      await Promise.all([Promise.resolve(onRefresh()), minSpin]);
    } finally {
      setInternalLoading(false);
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={spinning}
      title={title}
      onClick={() => void handleClick()}
      className={cn(
        "h-8 shrink-0 gap-1.5 border-white/10 bg-dark-3 px-2.5 text-xs font-semibold text-slate-200 transition hover:border-sky-400/30 hover:bg-dark-4 hover:text-white disabled:opacity-70",
        className
      )}
    >
      <RefreshCw size={13} className={cn("shrink-0", spinning && "animate-spin text-sky-400")} />
      <span>{spinning ? "Refreshing..." : label}</span>
    </Button>
  );
};

export default RefreshButton;
