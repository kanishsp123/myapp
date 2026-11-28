import React, { useEffect, useState } from 'react';
import { Search, AlertCircle, CheckCircle2, Clock, User } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import {
  StatusBadge,
  SeverityIndicator,
  formatCategory,
  formatMeal,
  formatTimestamp,
} from './StatusBadge.tsx';
import { AiTraceTimeline } from './ComplaintDetailModal.tsx';
import type { ComplaintRecord } from '../types.ts';

interface TrackComplaintViewProps {
  token: string;
  initialCode?: string | null;
}

export function TrackComplaintView({ token, initialCode }: TrackComplaintViewProps) {
  const [codeInput, setCodeInput] = useState(initialCode ?? '');
  const [complaint, setComplaint] = useState<ComplaintRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recentCodes, setRecentCodes] = useState<string[]>([]);

  useEffect(() => {
    api
      .getComplaints(token)
      .then((res) => setRecentCodes(res.complaints.slice(0, 5).map((c) => c.complaint_code)))
      .catch(() => {});
  }, [token]);

  async function lookup(targetCode: string) {
    const cleaned = targetCode.trim().toUpperCase();
    if (!cleaned) return;
    setCodeInput(cleaned);
    setLoading(true);
    setError(null);
    try {
      const res = await api.trackComplaint(token, cleaned);
      setComplaint(res.complaint);
    } catch (err) {
      setComplaint(null);
      setError(err instanceof ApiError ? err.message : 'Unable to find that complaint ID.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (initialCode) {
      void lookup(initialCode);
    }
  }, [initialCode]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void lookup(codeInput);
  }

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
          Track Complaint by ID
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Enter a unique MessOps complaint ID (for example, <span className="font-mono">MESS-2026-0030</span>) to inspect live status and official responses.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="MESS-2026-0030"
              className="w-full pl-10 pr-4 py-2.5 text-sm font-mono uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !codeInput.trim()}
            className="px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {loading ? 'Looking up...' : 'Track Status'}
          </button>
        </div>

        {recentCodes.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-500">
            <span>Recent IDs:</span>
            {recentCodes.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => lookup(code)}
                className="font-mono text-teal-700 hover:text-teal-900 hover:underline cursor-pointer"
              >
                {code}
              </button>
            ))}
          </div>
        )}
      </form>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {complaint && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <div className="flex items-center gap-3">
                <h2 className="font-mono text-lg font-semibold text-slate-900">
                  {complaint.complaint_code}
                </h2>
                <StatusBadge status={complaint.status} />
              </div>
              <p className="text-xs text-slate-500 mt-1">
                {formatCategory(complaint.category)} · {formatMeal(complaint.meal)} · Reported{' '}
                {formatTimestamp(complaint.created_at)}
              </p>
            </div>
            <SeverityIndicator severity={complaint.severity} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
            <div className="flex items-center gap-2.5">
              <User className="w-4 h-4 text-slate-400 shrink-0" />
              <div>
                <p className="text-xs text-slate-500">Assigned Staff</p>
                <p className="font-medium text-slate-900">{complaint.assigned_to_name ?? 'Pending assignment'}</p>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-slate-400 shrink-0" />
              <div>
                <p className="text-xs text-slate-500">Last Updated</p>
                <p className="font-mono text-xs text-slate-800 mt-0.5 tabular-nums">
                  {formatTimestamp(complaint.updated_at)}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-slate-400 shrink-0" />
              <div>
                <p className="text-xs text-slate-500">Response Status</p>
                <p className="font-medium text-slate-900">
                  {complaint.approved_reply ? 'Manager reply published' : 'Under review'}
                </p>
              </div>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-500 mb-1.5">Complaint Summary</p>
            <p className="text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-4 leading-relaxed">
              {complaint.description}
            </p>
          </div>

          {complaint.approved_reply ? (
            <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 space-y-1.5">
              <p className="text-xs font-semibold text-emerald-900">Official Mess Management Reply</p>
              <p className="text-sm text-slate-800 leading-relaxed">{complaint.approved_reply}</p>
              {complaint.reply_approved_at && (
                <p className="text-xs text-emerald-800">
                  Published {formatTimestamp(complaint.reply_approved_at)}
                </p>
              )}
            </div>
          ) : (
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-600">
              No manager-approved reply has been published yet. The assigned staff member is reviewing this ticket.
            </div>
          )}

          {complaint.trace_steps && complaint.trace_steps.length > 0 && (
            <div className="pt-4 border-t border-slate-200 space-y-3">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                AI Reasoning Trace
              </h3>
              <AiTraceTimeline steps={complaint.trace_steps} />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
