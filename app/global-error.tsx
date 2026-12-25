"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center bg-[#15181d] px-6 text-center text-white antialiased">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#1e2228] p-8 shadow-2xl">
          <h1 className="text-2xl font-bold">Application Error</h1>
          <p className="mt-2 text-sm text-slate-300">
            Confo encountered a critical error and could not render the page.
          </p>
          {error?.digest && (
            <p className="mt-2 font-mono text-xs text-slate-400">Reference: {error.digest}</p>
          )}
          <div className="mt-6 flex justify-center gap-3">
            <button
              type="button"
              onClick={() => reset()}
              className="rounded-lg bg-sky-400 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-300"
            >
              Reload App
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
