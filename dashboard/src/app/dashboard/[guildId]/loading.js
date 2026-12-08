export default function DashboardLoading() {
  return (
    <div className="animate-pulse space-y-6">
      <div className="h-56 rounded-5xl bg-gradient-to-br from-ink-200/80 to-ink-200/40" />
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-5 w-36 rounded-lg bg-ink-200/70" />
          <div className="h-3 w-56 rounded bg-ink-200/50" />
        </div>
        <div className="h-10 w-72 rounded-xl bg-ink-200/60" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="h-44 rounded-3xl border border-ink-200/60 bg-white/70" />
        ))}
      </div>
    </div>
  );
}
