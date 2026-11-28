import React, { useEffect, useState } from 'react';
import { RefreshCw, ClipboardList } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { formatRole, formatTimestamp } from './StatusBadge.tsx';
import type { AuditLogEntry } from '../types.ts';

export function AuditLogsView({ token }: { token: string }) {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState('all');
  const [entityFilter, setEntityFilter] = useState('all');

  async function loadLogs() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAuditLogs(token, {
        action: actionFilter,
        entity_type: entityFilter,
        limit: 150,
      });
      setLogs(res.logs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load audit logs.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadLogs();
  }, [token, actionFilter, entityFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            System Audit Log
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Immutable chronological record of every status change, manager reply approval, user change, and AI agent tool call.
          </p>
        </div>

        <button
          type="button"
          onClick={loadLogs}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          Refresh
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <select
          aria-label="Filter by action"
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
        >
          <option value="all">All Actions</option>
          <option value="COMPLAINT_CREATED">Complaint Created</option>
          <option value="AI_TRIAGE_STARTED">AI Triage Started</option>
          <option value="AI_TOOL_CALL">AI Tool Call</option>
          <option value="AI_TRIAGE_COMPLETED">AI Triage Completed</option>
          <option value="AI_TRIAGE_FAILED">AI Triage Failed</option>
          <option value="STATUS_CHANGED">Status Changed</option>
          <option value="STAFF_ASSIGNED">Staff Assigned</option>
          <option value="REPLY_APPROVED">Reply Approved</option>
          <option value="COMPLAINTS_EXPORTED_CSV">CSV Exported</option>
          <option value="USER_CREATED">User Created</option>
          <option value="USER_ROLE_UPDATED">User Role Updated</option>
          <option value="USER_DELETED">User Deleted</option>
        </select>

        <select
          aria-label="Filter by entity type"
          value={entityFilter}
          onChange={(e) => setEntityFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
        >
          <option value="all">All Entities</option>
          <option value="complaint">Complaint</option>
          <option value="user">User</option>
          <option value="system">System</option>
        </select>

        <span className="ml-auto text-xs font-mono text-slate-500 tabular-nums">
          {logs.length} events
        </span>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="divide-y divide-slate-200">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-12 px-4 flex items-center gap-4 animate-pulse">
                <div className="w-32 h-4 bg-slate-100 rounded" />
                <div className="w-36 h-4 bg-slate-100 rounded" />
                <div className="flex-1 h-4 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-2">
            <ClipboardList className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm text-slate-500">No audit events match the selected filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Entity</th>
                  <th className="py-3 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                      {formatTimestamp(log.created_at)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="font-medium text-slate-900">{log.actor_name}</span>
                      <span className="text-slate-400"> · {formatRole(log.actor_role)}</span>
                    </td>
                    <td className="py-3 px-4 font-mono font-medium text-slate-800 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-3 px-4 font-mono text-teal-800 whitespace-nowrap">
                      {log.entity_type}:{log.entity_id}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600 max-w-md truncate">
                      {log.details ? JSON.stringify(log.details) : '—'}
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
