import Image from "next/image";
import { auth } from "@/auth";
import HomeHeroActions from "@/components/home-hero-actions";

const Home = async () => {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id ?? null;

  return (
    <main className="mx-auto flex min-h-[calc(100vh-5rem)] max-w-6xl flex-col items-center justify-center gap-10 px-6 py-12 text-white md:grid md:grid-cols-[1fr_1.1fr]">
      <div className="flex justify-center">
        <Image
          src="/images/7.jpg"
          width={520}
          height={520}
          priority
          className="max-h-[440px] w-auto rounded-2xl object-cover shadow-2xl"
          alt="Confo virtual conference illustration"
        />
      </div>
      <div className="flex flex-col items-start space-y-5">
        <span className="rounded-full bg-sky-400/15 px-3.5 py-1 text-xs font-semibold uppercase tracking-wider text-sky-300">
          Team Video Workspaces
        </span>
        <h1 className="text-5xl font-extrabold italic tracking-tight text-sky-400 sm:text-6xl">
          Confo
        </h1>
        <p className="text-xl font-medium leading-relaxed text-slate-200 sm:text-2xl">
          Persistent video conference rooms for office teams, classrooms, and study groups — organize members, schedule calls, and review recordings in one place.
        </p>
        <HomeHeroActions initialUserId={userId} />
      </div>
    </main>
  );
};

export default Home;
