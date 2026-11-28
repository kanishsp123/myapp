import React, { useState } from 'react';
import { ShieldCheck, UtensilsCrossed, UserCheck, ArrowRight, AlertCircle } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import type { UserPublic, UserRole } from '../types.ts';

interface AuthScreenProps {
  onAuthenticated: (token: string, user: UserPublic) => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [department, setDepartment] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loadingRole, setLoadingRole] = useState<UserRole | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDemo(role: UserRole) {
    setError(null);
    setLoadingRole(role);
    try {
      const res = await api.demoLogin(role);
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in with demo account.');
    } finally {
      setLoadingRole(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res =
        mode === 'login'
          ? await api.login(email, password)
          : await api.register({ name, email, password, department: department || undefined });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <header className="bg-white border-b border-slate-200 px-6 lg:px-10 py-4 flex items-center justify-between gap-8">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <div className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center">
            <UtensilsCrossed className="w-4 h-4" />
          </div>
          <span className="font-display font-bold text-lg tracking-tight text-slate-900">
            MessOps Agent
          </span>
        </div>
        <span className="text-xs text-slate-500 hidden sm:inline">
          College Hostel Mess · Complaint Triage & Food Quality Monitor
        </span>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-10 lg:py-14 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        {/* Left: Operational overview + Demo Login buttons */}
        <section className="lg:col-span-7 space-y-8">
          <div className="space-y-3">
            <p className="text-sm font-medium text-teal-700">Automated Food Quality Operations</p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance leading-tight">
              AI-assisted complaint triage and food-safety monitoring for campus dining halls.
            </h1>
            <p className="text-slate-600 text-base leading-relaxed max-w-2xl">
              Students log dining issues with photo evidence and receive a unique tracking ID. A server-side Gemini triage agent classifies severity, checks historical similarity, cites food-safety guidelines, assigns staff, and drafts manager-ready responses.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Instant Demo Access
                </h2>
                <p className="text-sm text-slate-500">
                  Explore the full role-based workflow with pre-seeded campus data.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                disabled={loadingRole !== null}
                onClick={() => handleDemo('student')}
                className="group text-left p-4 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-teal-600 transition-colors cursor-pointer disabled:opacity-60"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-display text-sm font-semibold text-slate-900">
                    Student Demo
                  </span>
                  <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-teal-700 transition-transform group-hover:translate-x-0.5" />
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Submit complaints with photos, track by ID, and search past reports.
                </p>
                <p className="mt-2.5 text-xs font-mono text-slate-500">
                  {loadingRole === 'student' ? 'Signing in...' : 'Aarav Sharma'}
                </p>
              </button>

              <button
                type="button"
                disabled={loadingRole !== null}
                onClick={() => handleDemo('manager')}
                className="group text-left p-4 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-teal-600 transition-colors cursor-pointer disabled:opacity-60"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-display text-sm font-semibold text-slate-900">
                    Manager Demo
                  </span>
                  <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-teal-700 transition-transform group-hover:translate-x-0.5" />
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  View analytics, recurring alerts, AI reasoning traces, approve replies, export CSV.
                </p>
                <p className="mt-2.5 text-xs font-mono text-slate-500">
                  {loadingRole === 'manager' ? 'Signing in...' : 'Priya Nair'}
                </p>
              </button>

              <button
                type="button"
                disabled={loadingRole !== null}
                onClick={() => handleDemo('admin')}
                className="group text-left p-4 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-teal-600 transition-colors cursor-pointer disabled:opacity-60"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-display text-sm font-semibold text-slate-900">
                    Admin Demo
                  </span>
                  <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-teal-700 transition-transform group-hover:translate-x-0.5" />
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Full operations access plus user role administration and audit logs.
                </p>
                <p className="mt-2.5 text-xs font-mono text-slate-500">
                  {loadingRole === 'admin' ? 'Signing in...' : 'Dr. R. Kulkarni'}
                </p>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-2 text-sm">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
              <div>
                <h3 className="font-semibold text-slate-900">5-Tool Gemini Triage Trace</h3>
                <p className="text-slate-600 mt-0.5">
                  Every complaint runs classification, vector similarity search, food-safety RAG citations, staff routing, and draft reply generation.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <UserCheck className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
              <div>
                <h3 className="font-semibold text-slate-900">Human-in-the-Loop Governance</h3>
                <p className="text-slate-600 mt-0.5">
                  Managers review and approve AI-drafted replies before students see them, with every state transition logged in SQLite.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Right: Standard Email/Password Auth Form */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Student Register
            </button>
          </div>

          {error && (
            <div className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="auth-name">
                    Full Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Ananya Verma"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="auth-dept">
                    Hostel / Department
                  </label>
                  <input
                    id="auth-dept"
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="e.g., B.Tech Mech · Hostel 3"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="auth-email">
                Campus Email
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@messops.edu"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5" htmlFor="auth-password">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              {submitting
                ? mode === 'login'
                  ? 'Signing in...'
                  : 'Creating account...'
                : mode === 'login'
                  ? 'Sign In'
                  : 'Create Student Account'}
            </button>
          </form>

          {mode === 'login' && (
            <div className="mt-6 pt-5 border-t border-slate-200 text-xs text-slate-500 space-y-1.5">
              <p className="font-medium text-slate-700">Seeded credentials for manual login:</p>
              <p className="font-mono">student@messops.edu / student123</p>
              <p className="font-mono">manager@messops.edu / manager123</p>
              <p className="font-mono">admin@messops.edu / admin123</p>
            </div>
          )}
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white px-6 py-4 text-center text-xs text-slate-500">
        MessOps Agent · Campus Dining Quality & Safety Operations
      </footer>
    </div>
  );
}
