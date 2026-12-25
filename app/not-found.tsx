import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[calc(100vh-5rem)] max-w-lg flex-col items-center justify-center px-6 py-12 text-center text-white">
      <div className="w-full rounded-3xl border border-white/10 bg-dark-1 p-8 shadow-2xl">
        <p className="text-sm font-bold uppercase tracking-widest text-sky-400">404</p>
        <h1 className="mt-2 text-2xl font-extrabold">Page Not Found</h1>
        <p className="mt-2 text-sm text-slate-400">
          The room or page you requested could not be found or may have been moved.
        </p>
        <div className="mt-6 flex justify-center">
          <Link href="/">
            <Button className="bg-sky-400 font-semibold text-slate-950 hover:bg-sky-500">
              Go to Confo Home
            </Button>
          </Link>
        </div>
      </div>
    </main>
  );
}
