import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Inbox,
  PlusCircle,
  Search,
  Hash,
  BookOpen,
  ClipboardList,
  Users,
  LogOut,
  Menu,
  X,
  UtensilsCrossed,
} from 'lucide-react';
import { api } from './lib/api.ts';
import { AuthScreen } from './components/AuthScreen.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { ComplaintsView } from './components/ComplaintsView.tsx';
import { SubmitComplaintView } from './components/SubmitComplaintView.tsx';
import { TrackComplaintView } from './components/TrackComplaintView.tsx';
import { SearchView } from './components/SearchView.tsx';
import { GuidelinesView } from './components/GuidelinesView.tsx';
import { AuditLogsView } from './components/AuditLogsView.tsx';
import { UsersView } from './components/UsersView.tsx';
import { ComplaintDetailModal } from './components/ComplaintDetailModal.tsx';
import { formatRole } from './components/StatusBadge.tsx';
import type { StaffMember, UserPublic, UserRole } from './types.ts';

type NavTab =
  | 'dashboard'
  | 'complaints'
  | 'submit'
  | 'track'
  | 'search'
  | 'guidelines'
  | 'audit'
  | 'users';

const TAB_TITLES: Record<NavTab, string> = {
  dashboard: 'Dashboard',
  complaints: 'Complaints',
  submit: 'Submit Complaint',
  track: 'Track by ID',
  search: 'Semantic Search',
  guidelines: 'Food Safety Rules',
  audit: 'Audit Logs',
  users: 'User Management',
};

function defaultTabForRole(role: UserRole): NavTab {
  return role === 'student' ? 'submit' : 'dashboard';
}

export default function App() {
  // Keep JWT strictly in React memory (never persisted to localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserPublic | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [selectedComplaintId, setSelectedComplaintId] = useState<number | null>(null);
  const [trackCode, setTrackCode] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [switchingRole, setSwitchingRole] = useState<UserRole | null>(null);

  useEffect(() => {
    if (!token) {
      setStaffList([]);
      return;
    }
    api
      .getStaff(token)
      .then((res) => setStaffList(res.staff))
      .catch(() => {});
  }, [token]);

  function handleAuthenticated(nextToken: string, nextUser: UserPublic) {
    setToken(nextToken);
    setUser(nextUser);
    setActiveTab(defaultTabForRole(nextUser.role));
    setSelectedComplaintId(null);
    setTrackCode(null);
  }

  function handleSignOut() {
    setToken(null);
    setUser(null);
    setSelectedComplaintId(null);
    setTrackCode(null);
    setMobileMenuOpen(false);
  }

  async function handleQuickSwitchRole(role: UserRole) {
    if (user?.role === role) return;
    setSwitchingRole(role);
    try {
      const res = await api.demoLogin(role);
      handleAuthenticated(res.token, res.user);
      setMobileMenuOpen(false);
    } finally {
      setSwitchingRole(null);
    }
  }

  if (!token || !user) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    roles: UserRole[];
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['manager', 'admin'] },
    {
      id: 'complaints',
      label: user.role === 'student' ? 'My Complaints' : 'Complaints Queue',
      icon: Inbox,
      roles: ['student', 'manager', 'admin'],
    },
    { id: 'submit', label: 'Submit Complaint', icon: PlusCircle, roles: ['student', 'manager', 'admin'] },
    { id: 'track', label: 'Track by ID', icon: Hash, roles: ['student', 'manager', 'admin'] },
    { id: 'search', label: 'Semantic Search', icon: Search, roles: ['student', 'manager', 'admin'] },
    { id: 'guidelines', label: 'Food Safety Rules', icon: BookOpen, roles: ['student', 'manager', 'admin'] },
    { id: 'audit', label: 'Audit Logs', icon: ClipboardList, roles: ['admin'] },
    { id: 'users', label: 'Users', icon: Users, roles: ['admin'] },
  ];

  const visibleNav = navItems.filter((item) => item.roles.includes(user.role));

  function openTrackCode(code: string) {
    setTrackCode(code);
    setActiveTab('track');
  }

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center shrink-0">
            <UtensilsCrossed className="w-4 h-4" />
          </div>
          <span className="font-display font-bold text-base tracking-tight text-slate-900 truncate">
            MessOps Agent
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation"
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary navigation">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-teal-50 text-teal-900'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-teal-700' : 'text-slate-400'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Demo Role Switcher & Account Footer */}
      <div className="p-4 border-t border-slate-200 space-y-3 bg-slate-50/70">
        <div>
          <p className="text-[11px] font-medium text-slate-500 mb-1.5">Switch Demo Role</p>
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-200/70 rounded-lg">
            {(['student', 'manager', 'admin'] as UserRole[]).map((role) => (
              <button
                key={role}
                type="button"
                disabled={switchingRole !== null}
                onClick={() => handleQuickSwitchRole(role)}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer capitalize ${
                  user.role === role
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {switchingRole === role ? '...' : role}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-900 truncate">{user.name}</p>
            <p className="text-xs text-slate-500 truncate">
              {formatRole(user.role)} · {user.email}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            title="Sign out"
            aria-label="Sign out"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="w-64 max-w-[80vw] h-full">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Close menu backdrop"
            className="flex-1 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline">MessOps</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-display font-semibold text-slate-900 truncate">
                {TAB_TITLES[activeTab]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeTab !== 'submit' && (
              <button
                type="button"
                onClick={() => setActiveTab('submit')}
                className="px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                New Complaint
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          {activeTab === 'dashboard' && (user.role === 'manager' || user.role === 'admin') && (
            <DashboardView
              token={token}
              refreshKey={refreshKey}
              onSelectComplaint={(id) => setSelectedComplaintId(id)}
              onTrackCode={openTrackCode}
              onNavigateComplaints={() => setActiveTab('complaints')}
            />
          )}

          {activeTab === 'complaints' && (
            <ComplaintsView
              token={token}
              userRole={user.role}
              refreshKey={refreshKey}
              onSelectComplaint={(id) => setSelectedComplaintId(id)}
              onCreateNew={() => setActiveTab('submit')}
            />
          )}

          {activeTab === 'submit' && (
            <SubmitComplaintView
              token={token}
              onSubmitted={() => setRefreshKey((k) => k + 1)}
            />
          )}

          {activeTab === 'track' && (
            <TrackComplaintView token={token} initialCode={trackCode} />
          )}

          {activeTab === 'search' && (
            <SearchView
              token={token}
              userRole={user.role}
              onSelectComplaint={(id) => setSelectedComplaintId(id)}
              onTrackCode={openTrackCode}
            />
          )}

          {activeTab === 'guidelines' && <GuidelinesView token={token} />}

          {activeTab === 'audit' && user.role === 'admin' && <AuditLogsView token={token} />}

          {activeTab === 'users' && user.role === 'admin' && (
            <UsersView token={token} currentUserId={user.id} />
          )}
        </main>
      </div>

      {selectedComplaintId !== null && (
        <ComplaintDetailModal
          token={token}
          complaintId={selectedComplaintId}
          userRole={user.role}
          staffList={staffList}
          onClose={() => setSelectedComplaintId(null)}
          onUpdated={() => setRefreshKey((k) => k + 1)}
        />
      )}
    </div>
  );
}
