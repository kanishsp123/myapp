import React, { useState } from 'react';
import { Search, Loader2, AlertCircle } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import {
  StatusBadge,
  SeverityIndicator,
  formatCategory,
  formatMeal,
  formatTimestamp,
} from './StatusBadge.tsx';
import type { SearchResultItem, UserRole } from '../types.ts';

interface SearchViewProps {
  token: string;
  userRole: UserRole;
  onSelectComplaint: (id: number) => void;
  onTrackCode: (code: string) => void;
}

const EXAMPLE_QUERIES = [
  'greasy oily plates stacked wet',
  'undercooked rice and lukewarm dal',
  'breakfast poha and eggs running out early',
  'sour milk or spoiled curd dairy',
  'plastic or hair contamination in curry',
];

export function SearchView({ token, userRole, onSelectComplaint, onTrackCode }: SearchViewProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [meal, setMeal] = useState('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResultItem[] | null>(null);
  const [mode, setMode] = useState<'semantic' | 'keyword_fallback' | null>(null);
  const [lastQuery, setLastQuery] = useState('');

  async function executeSearch(searchText: string) {
    const trimmed = searchText.trim();
    if (trimmed.length < 2) {
      setError('Enter at least 2 characters to search.');
      return;
    }
    setQuery(trimmed);
    setError(null);
    setLoading(true);
    try {
      const res = await api.searchComplaints(token, trimmed, { category, meal });
      setResults(res.results);
      setMode(res.mode);
      setLastQuery(res.query);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Search failed.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void executeSearch(query);
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
          Semantic Complaint Search
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Search across all historical complaints using Gemini vector embeddings and cosine similarity, with automatic keyword fallback.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Describe an issue in natural language (e.g. cold rice or dirty water cooler)..."
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
            />
          </div>

          <select
            aria-label="Filter category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
          >
            <option value="all">All Categories</option>
            <option value="hygiene">Hygiene</option>
            <option value="quality">Quality</option>
            <option value="quantity">Quantity</option>
            <option value="other">Other</option>
          </select>

          <select
            aria-label="Filter meal"
            value={meal}
            onChange={(e) => setMeal(e.target.value)}
            className="px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
          >
            <option value="all">All Meals</option>
            <option value="breakfast">Breakfast</option>
            <option value="lunch">Lunch</option>
            <option value="dinner">Dinner</option>
          </select>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            Search
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-500">
          <span>Try queries:</span>
          {EXAMPLE_QUERIES.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => executeSearch(q)}
              className="text-teal-700 hover:text-teal-900 hover:underline cursor-pointer"
            >
              “{q}”
            </button>
          ))}
        </div>
      </form>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {results !== null && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              Found <strong className="font-mono text-slate-900 tabular-nums">{results.length}</strong>{' '}
              matches for “{lastQuery}”
            </span>
            <span>
              Ranking mode:{' '}
              <strong className="font-mono text-slate-800">
                {mode === 'semantic' ? 'Gemini Embeddings (Cosine)' : 'Keyword Similarity Fallback'}
              </strong>
            </span>
          </div>

          {results.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              No similar complaints matched your query. Try broader dining or food-safety terms.
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              {results.map(({ complaint, score, method }) => (
                <div
                  key={complaint.id}
                  onClick={() =>
                    userRole === 'student'
                      ? onTrackCode(complaint.complaint_code)
                      : onSelectComplaint(complaint.id)
                  }
                  className="p-5 hover:bg-slate-50 transition-colors cursor-pointer space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-xs font-semibold text-teal-800">
                        {complaint.complaint_code}
                      </span>
                      <StatusBadge status={complaint.status} />
                      <SeverityIndicator severity={complaint.severity} />
                      <span className="text-xs text-slate-500">
                        {formatCategory(complaint.category)} · {formatMeal(complaint.meal)} ·{' '}
                        {formatTimestamp(complaint.created_at)}
                      </span>
                    </div>

                    <div className="text-xs font-mono text-slate-700 tabular-nums">
                      {Math.round(score * 100)}% match{' '}
                      <span className="text-slate-400">
                        ({method === 'semantic' ? 'vector' : 'keyword'})
                      </span>
                    </div>
                  </div>

                  <p className="text-sm text-slate-900 leading-relaxed">{complaint.description}</p>

                  {complaint.approved_reply && (
                    <p className="text-xs text-slate-600">
                      <span className="font-medium text-emerald-800">Resolution reply:</span>{' '}
                      {complaint.approved_reply}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
