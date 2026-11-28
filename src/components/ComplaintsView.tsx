import React, { useEffect, useState } from 'react';
import { Download, Plus, Search, FileText, Camera } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import {
  StatusBadge,
  SeverityIndicator,
  formatCategory,
  formatMeal,
  formatTimestamp,
} from './StatusBadge.tsx';
import type { ComplaintRecord, UserRole } from '../types.ts';

interface ComplaintsViewProps {
  token: string;
  userRole: UserRole;
  refreshKey: number;
  onSelectComplaint: (id: number) => void;
  onCreateNew: () => void;
}

export function ComplaintsView({
  token,
  userRole,
  refreshKey,
  onSelectComplaint,
  onCreateNew,
}: ComplaintsViewProps) {
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('all');
  const [category, setCategory] = useState('all');
  const [meal, setMeal] = useState('all');
  const [severity, setSeverity] = useState('all');
  const [search, setSearch] = useState('');
  const [exporting, setExporting] = useState(false);

  const isManagerOrAdmin = userRole === 'manager' || userRole === 'admin';

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const timer = setTimeout(() => {
      api
        .getComplaints(token, { status, category, meal, severity, q: search })
        .then((res) => {
          if (active) setComplaints(res.complaints);
        })
        .catch((err) => {
          if (active) setError(err instanceof ApiError ? err.message : 'Failed to fetch complaints.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [token, status, category, meal, severity, search, refreshKey]);

  async function handleExportCsv() {
    setExporting(true);
    try {
      await api.exportCsv(token, { status, category });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'CSV export failed.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            {isManagerOrAdmin ? 'Complaints Queue' : 'My Submitted Complaints'}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {isManagerOrAdmin
              ? 'Filter, inspect AI reasoning traces, assign staff, and approve replies.'
              : 'Track your reported dining issues, AI triage status, and mess management responses.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {isManagerOrAdmin && (
            <button
              type="button"
              disabled={exporting}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              {exporting ? 'Exporting...' : 'Export CSV'}
            </button>
          )}
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            New Complaint
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="lg:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by ID, text, or owner..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
          />
        </div>

        <select
          aria-label="Filter by status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
        >
          <option value="all">All Statuses</option>
          <option value="open">Open</option>
          <option value="triaged">Triaged</option>
          <option value="in_progress">In Progress</option>
          <option value="resolved">Resolved</option>
          <option value="dismissed">Dismissed</option>
        </select>

        <select
          aria-label="Filter by category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
        >
          <option value="all">All Categories</option>
          <option value="hygiene">Hygiene</option>
          <option value="quality">Quality</option>
          <option value="quantity">Quantity</option>
          <option value="other">Other</option>
        </select>

        <select
          aria-label="Filter by meal"
          value={meal}
          onChange={(e) => setMeal(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
        >
          <option value="all">All Meals</option>
          <option value="breakfast">Breakfast</option>
          <option value="lunch">Lunch</option>
          <option value="dinner">Dinner</option>
        </select>

        <select
          aria-label="Filter by severity"
          value={severity}
          onChange={(e) => setSeverity(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
        >
          <option value="all">All Severities</option>
          <option value="5">S5 Critical</option>
          <option value="4">S4 High</option>
          <option value="3">S3 Moderate</option>
          <option value="2">S2 Minor</option>
          <option value="1">S1 Low</option>
        </select>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="divide-y divide-slate-200">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-14 px-4 flex items-center gap-4 animate-pulse">
                <div className="w-28 h-4 bg-slate-100 rounded" />
                <div className="flex-1 h-4 bg-slate-100 rounded" />
                <div className="w-24 h-4 bg-slate-100 rounded" />
                <div className="w-20 h-4 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : complaints.length === 0 ? (
          <div className="py-14 px-6 text-center space-y-3">
            <FileText className="w-8 h-8 text-slate-300 mx-auto" />
            <h3 className="font-display text-base font-semibold text-slate-900">
              No matching complaints found
            </h3>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Adjust your filters or log a new mess complaint to trigger the Gemini triage agent.
            </p>
            <button
              type="button"
              onClick={onCreateNew}
              className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Submit First Complaint
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Complaint ID</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4">Category / Meal</th>
                  <th className="py-3 px-4">Severity</th>
                  <th className="py-3 px-4">Assigned To</th>
                  <th className="py-3 px-4">Reply</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {complaints.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => onSelectComplaint(c.id)}
                    className="hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4 font-mono text-xs font-medium text-teal-800 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        {c.complaint_code}
                        {c.photo_path && (
                          <Camera
                            className="w-3.5 h-3.5 text-slate-400"
                            aria-label="Photo attached"
                          />
                        )}
                      </span>
                    </td>
                    <td className="py-3 px-4 max-w-md">
                      <p className="text-slate-900 line-clamp-1">{c.description}</p>
                      {isManagerOrAdmin && c.reporter_name && (
                        <p className="text-xs text-slate-500 mt-0.5">{c.reporter_name}</p>
                      )}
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
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      {c.approved_reply ? (
                        <span className="text-emerald-700 font-medium">Approved</span>
                      ) : c.ai_draft_reply ? (
                        <span className="text-amber-700">Draft ready</span>
                      ) : (
                        <span className="text-slate-400">Pending</span>
                      )}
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
        )}
      </div>
    </div>
  );
}
