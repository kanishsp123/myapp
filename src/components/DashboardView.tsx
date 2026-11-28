import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Download,
  RefreshCw,
  ArrowUpRight,
  CheckCircle2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import { api, ApiError } from '../lib/api.ts';
import {
  StatusBadge,
  SeverityIndicator,
  formatCategory,
  formatMeal,
  formatTimestamp,
} from './StatusBadge.tsx';
import type { ComplaintRecord, DashboardSummary } from '../types.ts';

interface DashboardViewProps {
  token: string;
  refreshKey: number;
  onSelectComplaint: (id: number) => void;
  onTrackCode: (code: string) => void;
  onNavigateComplaints: () => void;
}

export function DashboardView({
  token,
  refreshKey,
  onSelectComplaint,
  onTrackCode,
  onNavigateComplaints,
}: DashboardViewProps) {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  async function loadDashboard() {
    setLoading(true);
    setError(null);
    try {
      const summary = await api.getDashboard(token);
      setData(summary);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDashboard();
  }, [token, refreshKey]);

  async function handleExport() {
    setExporting(true);
    try {
      await api.exportCsv(token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to export CSV.');
    } finally {
      setExporting(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl" />
          ))}
        </div>
        <div className="h-44 bg-white border border-slate-200 rounded-xl" />
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-8 h-80 bg-white border border-slate-200 rounded-xl" />
          <div className="xl:col-span-4 h-80 bg-white border border-slate-200 rounded-xl" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-white border border-red-200 rounded-xl p-6 text-sm text-red-800 flex items-center justify-between gap-4">
        <span>{error ?? 'Dashboard data unavailable.'}</span>
        <button
          type="button"
          onClick={loadDashboard}
          className="px-3.5 py-2 text-xs font-medium bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  const resolvedRate =
    data.totals.total > 0
      ? Math.round((data.totals.resolved / data.totals.total) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Header action strip */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Operations Overview
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Live food-quality monitoring, weekly volume trends, and 7-day recurring-issue detection.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={loadDashboard}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            {exporting ? 'Exporting...' : 'Export CSV'}
          </button>
        </div>
      </div>

      {/* 4-column KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Complaints</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {data.totals.total}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {data.totals.open + data.totals.triaged + data.totals.in_progress} active · {data.totals.resolved} resolved
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Active High Severity (S4–S5)</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-red-700 tabular-nums">
            {data.totals.high_severity}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Unresolved hygiene & safety escalations
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Pending Reply Approval</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-amber-700 tabular-nums">
            {data.totals.pending_approval}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            AI drafts awaiting manager sign-off
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Resolution Rate</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-emerald-700 tabular-nums">
            {resolvedRate}%
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {data.totals.resolved} of {data.totals.total} tickets closed
          </p>
        </div>
      </div>

      {/* Recurring-Issue Alerts (3+ similar within 7 days) */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Recurring-Issue Alerts (3+ similar reports in 7 days)
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {data.recurring_alerts.length} active {data.recurring_alerts.length === 1 ? 'alert' : 'alerts'}
          </span>
        </div>

        {data.recurring_alerts.length === 0 ? (
          <div className="p-6 flex items-center gap-3 text-sm text-slate-600">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>No recurring complaint clusters detected across the last 7 days.</span>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {data.recurring_alerts.map((alert) => (
              <div key={alert.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <h3 className="font-display text-sm font-semibold text-slate-900">
                      {alert.title}
                    </h3>
                    <span className="text-xs font-mono font-semibold text-red-700 tabular-nums">
                      {alert.count} reports in {alert.window_days}d
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Category: {formatCategory(alert.category)} · Meal:{' '}
                    {alert.meal === 'mixed' ? 'Multiple meals' : formatMeal(alert.meal)} · Avg Severity:{' '}
                    <span className="font-mono tabular-nums">S{alert.avg_severity}</span>
                  </p>
                  <p className="text-sm text-slate-700">{alert.recommended_action}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {alert.complaint_codes.map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => onTrackCode(code)}
                      className="px-2.5 py-1 text-xs font-mono text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 transition-colors cursor-pointer"
                    >
                      {code}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Weekly Trend Chart + Breakdowns */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-8 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Weekly Complaint Trend
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Complaints grouped by week and category over the past 6 weeks
              </p>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.weekly_trend} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="week_label"
                  tick={{ fontSize: 12, fill: '#475569' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 12, fill: '#475569' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    boxShadow: '0 4px 12px rgba(15,23,42,0.06)',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Bar dataKey="hygiene" name="Hygiene" stackId="a" fill="#0f766e" radius={[0, 0, 0, 0]} />
                <Bar dataKey="quality" name="Quality" stackId="a" fill="#2563eb" radius={[0, 0, 0, 0]} />
                <Bar dataKey="quantity" name="Quantity" stackId="a" fill="#d97706" radius={[0, 0, 0, 0]} />
                <Bar dataKey="other" name="Other" stackId="a" fill="#64748b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Category, Status & Severity Breakdown */}
        <section className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 mb-3">
              By Category
            </h2>
            <div className="space-y-2.5">
              {data.by_category.map((row) => {
                const pct = data.totals.total > 0 ? Math.round((row.count / data.totals.total) * 100) : 0;
                return (
                  <div key={row.category} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">{formatCategory(row.category)}</span>
                      <span className="font-mono text-slate-600 tabular-nums">
                        {row.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-teal-700 rounded-full"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900 mb-3">
              By Severity
            </h2>
            <div className="grid grid-cols-5 gap-2 text-center">
              {data.by_severity.map((row) => (
                <div key={row.severity} className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-[11px] font-mono text-slate-500">S{row.severity}</p>
                  <p className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
                    {row.count}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900 mb-2.5">
              By Status
            </h2>
            <div className="grid grid-cols-2 gap-y-2 gap-x-4 text-xs">
              {data.by_status.map((row) => (
                <div key={row.status} className="flex items-center justify-between">
                  <span className="text-slate-600 capitalize">{row.status.replace('_', ' ')}</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">{row.count}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Recent High-Priority Open Queue */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Priority Unresolved Queue
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any complaint to inspect its AI reasoning trace and approve the drafted response.
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateComplaints}
            className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 cursor-pointer whitespace-nowrap"
          >
            View all complaints
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">ID</th>
                <th className="py-3 px-4">Description</th>
                <th className="py-3 px-4">Category / Meal</th>
                <th className="py-3 px-4">Severity</th>
                <th className="py-3 px-4">Owner</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Logged</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {data.recent_high_priority.map((c: ComplaintRecord) => (
                <tr
                  key={c.id}
                  onClick={() => onSelectComplaint(c.id)}
                  className="hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <td className="py-3 px-4 font-mono text-xs font-medium text-teal-800 whitespace-nowrap">
                    {c.complaint_code}
                  </td>
                  <td className="py-3 px-4 max-w-md">
                    <p className="text-slate-900 line-clamp-1">{c.description}</p>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                    {formatCategory(c.category)} · {formatMeal(c.meal)}
                  </td>
                  <td className="py-3 px-4">
                    <SeverityIndicator severity={c.severity} />
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                    {c.assigned_to_name ?? 'Unassigned'}
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge status={c.status} />
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
                    {formatTimestamp(c.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
