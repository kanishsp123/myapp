import type { ComplaintCategory, ComplaintStatus, UserRole } from '../types.ts';

const STATUS_META: Record<ComplaintStatus, { label: string; classes: string }> = {
  open: {
    label: 'Open',
    classes: 'bg-slate-100 text-slate-800 border-slate-300',
  },
  triaged: {
    label: 'Triaged',
    classes: 'bg-blue-50 text-blue-800 border-blue-200',
  },
  in_progress: {
    label: 'In Progress',
    classes: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  resolved: {
    label: 'Resolved',
    classes: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  dismissed: {
    label: 'Dismissed',
    classes: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

export function StatusBadge({ status }: { status: ComplaintStatus }) {
  const meta = STATUS_META[status] ?? STATUS_META.open;
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded border whitespace-nowrap ${meta.classes}`}
    >
      {meta.label}
    </span>
  );
}

export function SeverityIndicator({ severity }: { severity: number | null }) {
  if (!severity) {
    return <span className="text-xs font-mono text-slate-400">Pending</span>;
  }
  const labelMap: Record<number, string> = {
    1: 'S1 Low',
    2: 'S2 Minor',
    3: 'S3 Moderate',
    4: 'S4 High',
    5: 'S5 Critical',
  };
  const colorMap: Record<number, string> = {
    1: 'text-slate-600',
    2: 'text-slate-700',
    3: 'text-amber-700',
    4: 'text-orange-700 font-semibold',
    5: 'text-red-700 font-semibold',
  };
  return (
    <span className={`text-xs font-mono tabular-nums whitespace-nowrap ${colorMap[severity] ?? 'text-slate-700'}`}>
      {labelMap[severity] ?? `S${severity}`}
    </span>
  );
}

export function formatCategory(cat: ComplaintCategory | string | null | undefined): string {
  if (!cat) return 'Unspecified';
  return cat.charAt(0).toUpperCase() + cat.slice(1);
}

export function formatMeal(meal: string): string {
  return meal.charAt(0).toUpperCase() + meal.slice(1);
}

export function formatRole(role: UserRole | string): string {
  return role.charAt(0).toUpperCase() + role.slice(1);
}

export function formatTimestamp(ts: string | null | undefined): string {
  if (!ts) return '—';
  const normalized = ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
