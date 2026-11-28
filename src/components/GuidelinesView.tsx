import React, { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import { formatCategory } from './StatusBadge.tsx';
import type { FoodSafetyGuideline } from '../types.ts';

export function GuidelinesView({ token }: { token: string }) {
  const [guidelines, setGuidelines] = useState<FoodSafetyGuideline[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getGuidelines(token)
      .then((res) => {
        if (active) setGuidelines(res.guidelines);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : 'Failed to load guidelines.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
          Food Safety & Operations Guidelines
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          The 8 seeded compliance snippets indexed by the AI agent’s <span className="font-mono text-xs">lookup_food_safety_rules</span> RAG tool.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-44 bg-white border border-slate-200 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {guidelines.map((g) => (
            <article key={g.id} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-teal-800">{g.code}</span>
                  <span>{formatCategory(g.category)}</span>
                </div>
                <h2 className="font-display text-base font-semibold text-slate-900">{g.title}</h2>
                <p className="text-sm text-slate-700 leading-relaxed">{g.content}</p>
              </div>
              <div className="pt-3 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
                <BookOpen className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{g.source_reference}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
