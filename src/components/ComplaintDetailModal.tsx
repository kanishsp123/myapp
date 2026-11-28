import React, { useEffect, useState } from 'react';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  BookOpen,
  User,
  Wrench,
  Send,
  ImageOff,
} from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import {
  StatusBadge,
  SeverityIndicator,
  formatCategory,
  formatMeal,
  formatTimestamp,
} from './StatusBadge.tsx';
import type {
  AiTraceStep,
  ComplaintRecord,
  ComplaintStatus,
  StaffMember,
  UserRole,
} from '../types.ts';

interface ComplaintDetailModalProps {
  token: string;
  complaintId: number;
  userRole: UserRole;
  staffList: StaffMember[];
  onClose: () => void;
  onUpdated: (updated: ComplaintRecord) => void;
}

const TOOL_LABELS: Record<string, string> = {
  classify_complaint: 'Classify Complaint & Severity',
  find_similar_complaints: 'Find Similar Past Complaints',
  lookup_food_safety_rules: 'Lookup Food Safety Rules (RAG)',
  assign_complaint: 'Assign Staff Specialist',
  draft_reply: 'Draft Manager Reply',
};

export function AiTraceTimeline({ steps }: { steps: AiTraceStep[] }) {
  const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});

  if (!steps || steps.length === 0) {
    return (
      <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-600">
        No AI tool execution trace recorded for this complaint yet.
      </div>
    );
  }

  const toggle = (id: number) =>
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <div className="space-y-3">
      {steps.map((step) => {
        const isExpanded = Boolean(expandedIds[step.id]);
        const citations = Array.isArray(step.tool_result?.citations)
          ? (step.tool_result.citations as Array<{
              code: string;
              title: string;
              source_reference: string;
              snippet: string;
            }>)
          : null;
        const matches = Array.isArray(step.tool_result?.matches)
          ? (step.tool_result.matches as Array<{
              complaint_code: string;
              similarity: number;
              description: string;
            }>)
          : null;

        return (
          <div key={step.id} className="border border-slate-200 rounded-lg bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => toggle(step.id)}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-6 h-6 rounded-md bg-slate-100 text-slate-700 font-mono text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums">
                  {step.step_order}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">
                    {TOOL_LABELS[step.tool_name] ?? step.tool_name}
                  </p>
                  <p className="text-xs font-mono text-slate-500 truncate">{step.tool_name}</p>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {step.duration_ms} ms
                </span>
                {isExpanded ? (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                )}
              </div>
            </button>

            {/* Concise structured highlights always visible for key tools */}
            {citations && citations.length > 0 && (
              <div className="px-4 pb-3 pt-1 border-t border-slate-100 space-y-2">
                {citations.map((c) => (
                  <div key={c.code} className="text-xs bg-slate-50 rounded-md p-2.5 border border-slate-200/80">
                    <div className="flex items-center gap-2 font-medium text-slate-900">
                      <BookOpen className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span className="font-mono text-teal-800">[{c.code}]</span>
                      <span>{c.title}</span>
                    </div>
                    <p className="text-slate-600 mt-1 leading-relaxed">{c.snippet}</p>
                    <p className="text-slate-500 mt-1 italic">Source: {c.source_reference}</p>
                  </div>
                ))}
              </div>
            )}

            {matches && matches.length > 0 && (
              <div className="px-4 pb-3 pt-1 border-t border-slate-100 space-y-1.5">
                <p className="text-xs text-slate-500">
                  Matched via{' '}
                  <span className="font-mono text-slate-700">
                    {String(step.tool_result?.method ?? 'similarity')}
                  </span>
                </p>
                {matches.map((m) => (
                  <div
                    key={m.complaint_code}
                    className="flex items-start justify-between gap-3 text-xs bg-slate-50 rounded-md px-2.5 py-2 border border-slate-200/70"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-medium text-slate-800 mr-2">
                        {m.complaint_code}
                      </span>
                      <span className="text-slate-600">{m.description}</span>
                    </div>
                    <span className="font-mono text-teal-700 font-medium shrink-0 tabular-nums">
                      {Math.round(m.similarity * 100)}%
                    </span>
                  </div>
                ))}
              </div>
            )}

            {isExpanded && (
              <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 space-y-3 text-xs">
                <div>
                  <p className="font-medium text-slate-700 mb-1">Tool Arguments</p>
                  <pre className="p-2.5 rounded bg-white border border-slate-200 overflow-x-auto font-mono text-[11px] text-slate-700">
                    {JSON.stringify(step.tool_args, null, 2)}
                  </pre>
                </div>
                <div>
                  <p className="font-medium text-slate-700 mb-1">Tool Result</p>
                  <pre className="p-2.5 rounded bg-white border border-slate-200 overflow-x-auto font-mono text-[11px] text-slate-700">
                    {JSON.stringify(step.tool_result, null, 2)}
                  </pre>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function ComplaintDetailModal({
  token,
  complaintId,
  userRole,
  staffList,
  onClose,
  onUpdated,
}: ComplaintDetailModalProps) {
  const [complaint, setComplaint] = useState<ComplaintRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [triaging, setTriaging] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [statusVal, setStatusVal] = useState<ComplaintStatus>('open');
  const [staffVal, setStaffVal] = useState<string>('');
  const [severityVal, setSeverityVal] = useState<number>(3);
  const [imgError, setImgError] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const isManagerOrAdmin = userRole === 'manager' || userRole === 'admin';

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getComplaint(token, complaintId)
      .then((res) => {
        if (!active) return;
        setComplaint(res.complaint);
        setStatusVal(res.complaint.status);
        setStaffVal(res.complaint.assigned_staff_id ? String(res.complaint.assigned_staff_id) : '');
        setSeverityVal(res.complaint.severity ?? 3);
        setReplyText(res.complaint.approved_reply ?? res.complaint.ai_draft_reply ?? '');
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : 'Failed to load complaint details.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, complaintId]);

  async function handleSaveAssignment() {
    if (!complaint) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.updateComplaint(token, complaint.id, {
        status: statusVal,
        assigned_staff_id: staffVal ? Number(staffVal) : null,
        severity: severityVal,
      });
      setComplaint(res.complaint);
      onUpdated(res.complaint);
      setNotice('Complaint status and assignment updated.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update complaint.');
    } finally {
      setSaving(false);
    }
  }

  async function handleApproveReply(markStatus?: 'in_progress' | 'resolved') {
    if (!complaint || replyText.trim().length < 10) {
      setError('Reply must be at least 10 characters long.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.approveReply(token, complaint.id, {
        reply_text: replyText.trim(),
        mark_status: markStatus,
      });
      setComplaint(res.complaint);
      setStatusVal(res.complaint.status);
      onUpdated(res.complaint);
      setNotice(
        markStatus === 'resolved'
          ? 'Reply approved and complaint marked Resolved.'
          : 'Reply approved and published to the student.'
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to approve reply.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRerunTriage() {
    if (!complaint) return;
    setTriaging(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.rerunTriage(token, complaint.id);
      setComplaint(res.complaint);
      setStatusVal(res.complaint.status);
      setStaffVal(res.complaint.assigned_staff_id ? String(res.complaint.assigned_staff_id) : '');
      setSeverityVal(res.complaint.severity ?? 3);
      if (!res.complaint.approved_reply && res.complaint.ai_draft_reply) {
        setReplyText(res.complaint.ai_draft_reply);
      }
      onUpdated(res.complaint);
      if (res.ai_error) {
        setError(`AI Triage Error: ${res.ai_error}`);
      } else {
        setNotice('Gemini AI triage completed and trace updated.');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to re-run AI triage.');
    } finally {
      setTriaging(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Complaint details"
    >
      <div className="bg-white w-full max-w-3xl h-full overflow-y-auto border-l border-slate-200 flex flex-col">
        <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h2 className="font-mono text-base font-semibold text-slate-900">
                {complaint?.complaint_code ?? 'Loading...'}
              </h2>
              {complaint && <StatusBadge status={complaint.status} />}
            </div>
            {complaint && (
              <p className="text-xs text-slate-500 mt-1">
                {formatCategory(complaint.category)} · {formatMeal(complaint.meal)} · Logged{' '}
                {formatTimestamp(complaint.created_at)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 flex-1">
          {loading && (
            <div className="space-y-4 animate-pulse">
              <div className="h-24 bg-slate-100 rounded-lg" />
              <div className="h-40 bg-slate-100 rounded-lg" />
              <div className="h-48 bg-slate-100 rounded-lg" />
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{notice}</span>
            </div>
          )}

          {!loading && complaint && (
            <>
              {/* Description & Metadata */}
              <section className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-4 border-b border-slate-200 text-sm">
                  <div>
                    <p className="text-xs text-slate-500">Reporter</p>
                    <p className="font-medium text-slate-900 mt-0.5">{complaint.reporter_name ?? 'Student'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Severity</p>
                    <div className="mt-0.5">
                      <SeverityIndicator severity={complaint.severity} />
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Assigned Owner</p>
                    <p className="font-medium text-slate-900 mt-0.5 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-slate-400" />
                      {complaint.assigned_to_name ?? 'Unassigned'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">AI Classification</p>
                    <p className="font-medium text-slate-900 mt-0.5">
                      {formatCategory(complaint.ai_category ?? complaint.category)}
                    </p>
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-medium text-slate-500 mb-1.5">Student Complaint Description</h3>
                  <p className="text-sm text-slate-900 leading-relaxed bg-slate-50 border border-slate-200 rounded-lg p-4">
                    {complaint.description}
                  </p>
                </div>

                {complaint.ai_reasoning && (
                  <div>
                    <h3 className="text-xs font-medium text-slate-500 mb-1.5">AI Triage Assessment</h3>
                    <p className="text-sm text-slate-700 leading-relaxed">{complaint.ai_reasoning}</p>
                  </div>
                )}

                {complaint.ai_error && (
                  <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    <span className="font-semibold">Last AI Triage Warning: </span>
                    {complaint.ai_error}
                  </div>
                )}

                {complaint.photo_path && (
                  <div>
                    <h3 className="text-xs font-medium text-slate-500 mb-1.5">Attached Photo Evidence</h3>
                    {!imgError ? (
                      <img
                        src={complaint.photo_path}
                        alt={`Evidence for complaint ${complaint.complaint_code}`}
                        referrerPolicy="no-referrer"
                        onError={() => setImgError(true)}
                        className="max-h-72 rounded-lg border border-slate-200 object-contain bg-slate-50"
                      />
                    ) : (
                      <div className="h-32 rounded-lg border border-slate-200 bg-slate-50 flex flex-col items-center justify-center text-slate-500 text-xs gap-1.5">
                        <ImageOff className="w-5 h-5 text-slate-400" />
                        <span>Photo attachment unavailable</span>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Manager Controls */}
              {isManagerOrAdmin && (
                <section className="pt-5 border-t border-slate-200 space-y-5">
                  <div className="flex items-center justify-between gap-4">
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      Manager Triage & Resolution
                    </h3>
                    <button
                      type="button"
                      disabled={triaging}
                      onClick={handleRerunTriage}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${triaging ? 'animate-spin' : ''}`} />
                      {triaging ? 'Running Gemini Agent...' : 'Re-run AI Triage'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">Status</label>
                      <select
                        value={statusVal}
                        onChange={(e) => setStatusVal(e.target.value as ComplaintStatus)}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                      >
                        <option value="open">Open</option>
                        <option value="triaged">Triaged</option>
                        <option value="in_progress">In Progress</option>
                        <option value="resolved">Resolved</option>
                        <option value="dismissed">Dismissed</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">Assigned Staff</label>
                      <select
                        value={staffVal}
                        onChange={(e) => setStaffVal(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                      >
                        <option value="">Unassigned</option>
                        {staffList.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({formatCategory(s.specialty_category)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">Severity (1–5)</label>
                      <select
                        value={severityVal}
                        onChange={(e) => setSeverityVal(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                      >
                        <option value={1}>1 — Low</option>
                        <option value={2}>2 — Minor</option>
                        <option value={3}>3 — Moderate</option>
                        <option value={4}>4 — High</option>
                        <option value={5}>5 — Critical</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSaveAssignment}
                      className="px-4 py-2 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {saving ? 'Saving...' : 'Save Status & Assignment'}
                    </button>
                  </div>

                  {/* AI Draft Reply Approval */}
                  <div className="space-y-2.5 pt-2">
                    <div className="flex items-center justify-between">
                      <label className="text-sm font-medium text-slate-900" htmlFor="manager-reply">
                        Student Response {complaint.approved_reply ? '(Approved)' : '(AI Draft — Pending Approval)'}
                      </label>
                      {complaint.reply_approved_at && (
                        <span className="text-xs text-emerald-700 font-medium">
                          Approved {formatTimestamp(complaint.reply_approved_at)}
                        </span>
                      )}
                    </div>
                    <textarea
                      id="manager-reply"
                      rows={4}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Review or edit the AI-drafted reply before publishing to the student..."
                      className="w-full p-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                    />
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleApproveReply('in_progress')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Approve Reply
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleApproveReply('resolved')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approve & Mark Resolved
                      </button>
                    </div>
                  </div>
                </section>
              )}

              {/* Student view of approved reply */}
              {!isManagerOrAdmin && (
                <section className="pt-5 border-t border-slate-200">
                  <h3 className="font-display text-sm font-semibold text-slate-900 mb-2">
                    Mess Management Response
                  </h3>
                  {complaint.approved_reply ? (
                    <div className="p-4 rounded-lg bg-emerald-50/70 border border-emerald-200 text-sm text-slate-800 space-y-1.5">
                      <p className="leading-relaxed">{complaint.approved_reply}</p>
                      <p className="text-xs text-emerald-800">
                        Approved {formatTimestamp(complaint.reply_approved_at)}
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500">
                      Your complaint has been triaged by our AI agent and is awaiting manager review.
                    </p>
                  )}
                </section>
              )}

              {/* AI Reasoning Trace */}
              <section className="pt-5 border-t border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-teal-700" />
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      AI Reasoning Trace
                    </h3>
                  </div>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {complaint.trace_steps?.length ?? 0} tool calls
                  </span>
                </div>
                <AiTraceTimeline steps={complaint.trace_steps ?? []} />
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
