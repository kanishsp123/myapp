import React, { useState } from 'react';
import { Upload, X, CheckCircle2, AlertTriangle, Loader2, Copy, Check } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { StatusBadge, SeverityIndicator, formatCategory, formatMeal } from './StatusBadge.tsx';
import { AiTraceTimeline } from './ComplaintDetailModal.tsx';
import type { ComplaintCategory, ComplaintRecord, MealType } from '../types.ts';

interface SubmitComplaintViewProps {
  token: string;
  onSubmitted: (complaint: ComplaintRecord) => void;
}

export function SubmitComplaintView({ token, onSubmitted }: SubmitComplaintViewProps) {
  const [category, setCategory] = useState<ComplaintCategory>('hygiene');
  const [meal, setMeal] = useState<MealType>('lunch');
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    complaint: ComplaintRecord;
    aiSummary: string | null;
    aiError: string | null;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (!file) {
      setPhoto(null);
      setPreviewUrl(null);
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please upload a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Photo size must be under 5 MB.');
      return;
    }
    setError(null);
    setPhoto(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  function clearPhoto() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPhoto(null);
    setPreviewUrl(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (description.trim().length < 10) {
      setError('Please describe the issue in at least 10 characters so our triage agent can inspect it.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await api.createComplaint(token, {
        category,
        meal,
        description: description.trim(),
        photo,
      });
      setResult({
        complaint: res.complaint,
        aiSummary: res.ai_summary,
        aiError: res.ai_error,
      });
      onSubmitted(res.complaint);
      setDescription('');
      clearPhoto();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to submit complaint.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleCopyCode(code: string) {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
          Submit a Mess Complaint
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Every submission generates a unique tracking ID and automatically runs our 5-tool Gemini AI triage agent.
        </p>
      </div>

      {result && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Complaint Logged & Triaged
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Save your unique Complaint ID to check resolution progress anytime.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-3 py-1.5 rounded-lg">
                {result.complaint.complaint_code}
              </span>
              <button
                type="button"
                onClick={() => handleCopyCode(result.complaint.complaint_code)}
                className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                aria-label="Copy complaint ID"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {result.aiError && (
            <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <div>
                <p className="font-medium">Complaint saved, but Gemini AI triage returned an error</p>
                <p className="text-xs mt-0.5">{result.aiError}</p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
            <div>
              <p className="text-xs text-slate-500">Status</p>
              <div className="mt-1">
                <StatusBadge status={result.complaint.status} />
              </div>
            </div>
            <div>
              <p className="text-xs text-slate-500">Severity</p>
              <div className="mt-1">
                <SeverityIndicator severity={result.complaint.severity} />
              </div>
            </div>
            <div>
              <p className="text-xs text-slate-500">Assigned Owner</p>
              <p className="font-medium text-slate-900 mt-1">
                {result.complaint.assigned_to_name ?? 'Pending assignment'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Category / Meal</p>
              <p className="font-medium text-slate-900 mt-1">
                {formatCategory(result.complaint.ai_category ?? result.complaint.category)} ·{' '}
                {formatMeal(result.complaint.meal)}
              </p>
            </div>
          </div>

          {result.aiSummary && (
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-700">
              <p className="text-xs font-medium text-slate-500 mb-1">Agent Summary</p>
              <p>{result.aiSummary}</p>
            </div>
          )}

          {result.complaint.trace_steps && result.complaint.trace_steps.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                AI Reasoning Trace ({result.complaint.trace_steps.length} tool calls)
              </h3>
              <AiTraceTimeline steps={result.complaint.trace_steps} />
            </div>
          )}

          <div className="pt-2">
            <button
              type="button"
              onClick={() => setResult(null)}
              className="text-sm font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
            >
              Submit another complaint
            </button>
          </div>
        </section>
      )}

      {!result && (
        <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          {error && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Category</label>
              <div className="grid grid-cols-2 gap-2">
                {(['hygiene', 'quality', 'quantity', 'other'] as ComplaintCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`px-3 py-2.5 text-sm font-medium rounded-lg border transition-colors cursor-pointer ${
                      category === cat
                        ? 'bg-teal-50 border-teal-700 text-teal-900'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {formatCategory(cat)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">Meal Shift</label>
              <div className="grid grid-cols-3 gap-2">
                {(['breakfast', 'lunch', 'dinner'] as MealType[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMeal(m)}
                    className={`px-3 py-2.5 text-sm font-medium rounded-lg border transition-colors cursor-pointer ${
                      meal === m
                        ? 'bg-teal-50 border-teal-700 text-teal-900'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {formatMeal(m)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-medium text-slate-700" htmlFor="complaint-desc">
                Describe the issue
              </label>
              <span className="text-xs font-mono text-slate-400 tabular-nums">
                {description.length}/2000
              </span>
            </div>
            <textarea
              id="complaint-desc"
              rows={5}
              required
              minLength={10}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Include counter number, dish name, time observed, and specific hygiene or food-quality concern..."
              className="w-full p-3.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Photo Evidence (Optional)
            </label>
            {previewUrl ? (
              <div className="relative inline-block">
                <img
                  src={previewUrl}
                  alt="Complaint photo preview"
                  className="max-h-52 rounded-lg border border-slate-200 object-contain bg-slate-50"
                />
                <button
                  type="button"
                  onClick={clearPhoto}
                  aria-label="Remove photo"
                  className="absolute -top-2 -right-2 p-1 rounded-full bg-slate-900 text-white hover:bg-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <label className="flex flex-col items-center justify-center border border-dashed border-slate-300 rounded-lg p-6 bg-slate-50/70 hover:bg-slate-50 transition-colors cursor-pointer">
                <Upload className="w-5 h-5 text-slate-400 mb-2" />
                <span className="text-sm font-medium text-slate-700">
                  Click to attach a photo
                </span>
                <span className="text-xs text-slate-500 mt-0.5">
                  JPEG, PNG, or WebP up to 5 MB
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
            )}
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-4">
            <p className="text-xs text-slate-500">
              AI triage runs automatically on submit to classify severity, find similar reports, and cite FSSAI/campus guidelines.
            </p>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer disabled:opacity-70 whitespace-nowrap"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Submitting & Running AI Triage...
                </>
              ) : (
                'Submit Complaint'
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
