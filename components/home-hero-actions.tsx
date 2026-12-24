"use client";

import Link from "next/link";
import useUser from "@/hooks/useUser";
import { Button } from "@/components/ui/button";

const HomeHeroActions = ({ initialUserId }: { initialUserId: string | null }) => {
  const { user, isLoading } = useUser();
  const effectiveUserId = isLoading ? initialUserId : user?.id ?? null;

  return (
    <div className="flex flex-wrap gap-4 pt-2">
      {effectiveUserId ? (
        <Link href={`/user/${effectiveUserId}`}>
          <Button className="bg-sky-400 px-6 py-5 text-base font-semibold text-slate-950 hover:bg-sky-500">
            Open My Rooms
          </Button>
        </Link>
      ) : (
        <>
          <Link href="/signup">
            <Button className="bg-sky-400 px-6 py-5 text-base font-semibold text-slate-950 hover:bg-sky-500">
              Get Started Free
            </Button>
          </Link>
          <Link href="/login">
            <Button
              variant="outline"
              className="border-white/20 bg-dark-1 px-6 py-5 text-base text-white hover:bg-dark-3 hover:text-white"
            >
              Login
            </Button>
          </Link>
        </>
      )}
    </div>
  );
};

export default HomeHeroActions;
