import CallList from "@/components/call-list";

const Upcoming = () => {
  return (
    <section className="flex size-full flex-col gap-10 text-white">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold">Ongoing Meetings</h1>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-emerald-300">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
            </span>
            Live
          </span>
        </div>
        <CallList type="ongoing" />
      </div>

      <div className="space-y-4 border-t border-white/5 pt-8">
        <h2 className="text-3xl font-bold">Upcoming Meetings</h2>
        <CallList type="upcoming" />
      </div>
    </section>
  );
};

export default Upcoming;
