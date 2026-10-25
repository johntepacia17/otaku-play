const styles: Record<string, string> = {
  NEW: 'bg-zinc-700 text-zinc-100',
  QUEUED: 'bg-sky-900 text-sky-200',
  DRAFTED: 'bg-indigo-900 text-indigo-200',
  SKIPPED: 'bg-zinc-800 text-zinc-400',
  GENERATING: 'bg-sky-900 text-sky-200',
  READY: 'bg-emerald-900 text-emerald-200',
  APPROVED: 'bg-amber-900 text-amber-200',
  PUBLISHING: 'bg-amber-900 text-amber-200',
  SCHEDULED: 'bg-violet-900 text-violet-200',
  PUBLISHED: 'bg-green-800 text-green-100',
  FAILED: 'bg-red-900 text-red-200',
  REJECTED: 'bg-zinc-800 text-zinc-400',
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`rounded px-2 py-0.5 text-xs font-medium ${styles[status] ?? styles.NEW}`}>
      {status}
    </span>
  );
}
