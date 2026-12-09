export default function DashboardLoading() {
  return (
    <div role="status" aria-label="Loading dashboard" aria-busy="true" className="animate-pulse space-y-6">
      <span className="sr-only">Loading your snack club dashboard…</span>
      <div className="space-y-2"><div className="h-8 w-56 rounded-lg bg-muted" /><div className="h-4 w-72 max-w-full rounded bg-muted" /></div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <div key={i} className="h-24 rounded-2xl border border-border bg-surface" />)}</div>
      <div className="grid gap-4 lg:grid-cols-2">{Array.from({ length: 2 }, (_, i) => <div key={i} className="h-64 rounded-2xl border border-border bg-surface" />)}</div>
      <div className="h-52 rounded-2xl border border-border bg-surface" />
    </div>
  );
}
