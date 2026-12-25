"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[APP_ERROR_BOUNDARY]", error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-[calc(100vh-5rem)] max-w-lg flex-col items-center justify-center px-6 py-12 text-center text-white">
      <div className="w-full rounded-3xl border border-red-400/20 bg-dark-1 p-8 shadow-2xl">
        <span className="rounded-full bg-red-500/15 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-red-300">
          Unexpected Error
        </span>
        <h1 className="mt-4 text-2xl font-bold text-white">Something went wrong</h1>
        <p className="mt-2 text-sm text-slate-400">
          We ran into an unexpected error loading this view. Your rooms and meeting history are safe.
        </p>
        {error?.digest && (
          <p className="mt-2 font-mono text-xs text-slate-500">Error ID: {error.digest}</p>
        )}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button
            type="button"
            onClick={() => reset()}
            className="bg-sky-400 font-semibold text-slate-950 hover:bg-sky-500"
          >
            Try Again
          </Button>
          <Link href="/">
            <Button
              type="button"
              variant="outline"
              className="border-white/15 bg-dark-3 text-white hover:bg-dark-4 hover:text-white"
            >
              Back to Home
            </Button>
          </Link>
        </div>
      </div>
    </main>
  );
}
