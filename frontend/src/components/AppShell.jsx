import React, { useEffect, useMemo } from 'react';
import { NavLink, Outlet, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  LayoutDashboard,
  CheckSquare,
  ClipboardCheck,
  CalendarRange,
  Bell,
  Building2,
  Users,
  BookOpen,
  Gauge,
  BarChart3,
  FileCheck2,
  FolderArchive,
  GitCompareArrows,
  History,
  Layers,
  UploadCloud,
  ShieldAlert,
  Calculator,
  UserCircle,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import clsx from 'clsx';
import { ROLES } from '../lib/constants.js';
import { authApi, cycleApi } from '../api/endpoints.js';
import { useAuthStore } from '../store/authStore.js';
import { useUiStore } from '../store/uiStore.js';
import { NotificationBell } from '../features/notifications/Notifications.jsx';

/** Sidebar navigation table derived from role permissions (frontend.md §5.1) */
export const NAV_ITEMS = [
  {
    label: 'Dashboard',
    to: '/dashboard',
    icon: LayoutDashboard,
    roles: [ROLES.ADMIN, ROLES.DATA_OWNER, ROLES.APPROVER, ROLES.VIEWER],
  },
  {
    label: 'My Tasks',
    to: '/my-tasks',
    icon: CheckSquare,
    roles: [ROLES.ADMIN, ROLES.DATA_OWNER],
  },
  {
    label: 'Approval Queue',
    to: '/approvals',
    icon: ClipboardCheck,
    roles: [ROLES.ADMIN, ROLES.APPROVER],
  },
  {
    label: 'Periods',
    to: '/periods',
    icon: CalendarRange,
    roles: [ROLES.ADMIN, ROLES.DATA_OWNER, ROLES.APPROVER, ROLES.VIEWER],
  },
  {
    label: 'Notifications',
    to: '/notifications',
    icon: Bell,
    roles: [ROLES.ADMIN, ROLES.DATA_OWNER, ROLES.APPROVER, ROLES.VIEWER],
  },
  {
    label: 'Bulk Upload',
    to: '/evidence/bulk-upload',
    icon: UploadCloud,
    roles: [ROLES.ADMIN, ROLES.DATA_OWNER],
    section: 'Evidence Management',
  },
  {
    label: 'Mapping Review',
    to: '/evidence/mapping-review',
    icon: GitCompareArrows,
    roles: [ROLES.ADMIN, ROLES.DATA_OWNER, ROLES.APPROVER],
    section: 'Evidence Management',
  },
  {
    label: 'Evidence Repository',
    to: '/evidence/repository',
    icon: FolderArchive,
    roles: [ROLES.ADMIN, ROLES.DATA_OWNER, ROLES.APPROVER, ROLES.VIEWER],
    section: 'Evidence Management',
  },
  {
    label: 'Mapping Templates',
    to: '/evidence/templates',
    icon: Layers,
    roles: [ROLES.SUPER_ADMIN, ROLES.ADMIN, ROLES.ORG_ADMIN, ROLES.DATA_OWNER, ROLES.APPROVER, ROLES.VIEWER],
    section: 'Evidence Management',
  },
  {
    label: 'Upload History',
    to: '/evidence/history',
    icon: History,
    roles: [ROLES.ADMIN, ROLES.DATA_OWNER, ROLES.APPROVER],
    section: 'Evidence Management',
  },
  {
    label: 'Departments',
    to: '/master/departments',
    icon: Building2,
    roles: [ROLES.ADMIN],
    section: 'Master Data',
  },
  {
    label: 'Users & Roles',
    to: '/master/users',
    icon: Users,
    roles: [ROLES.ADMIN],
    section: 'Master Data',
  },
  {
    label: 'Standards',
    to: '/master/standards',
    icon: BookOpen,
    roles: [ROLES.ADMIN, ROLES.DATA_OWNER, ROLES.APPROVER, ROLES.VIEWER],
    section: 'Master Data',
  },
  {
    label: 'KPIs',
    to: '/master/kpis',
    icon: Gauge,
    roles: [ROLES.ADMIN, ROLES.DATA_OWNER, ROLES.APPROVER, ROLES.VIEWER],
    section: 'Master Data',
  },
  {
    label: 'Reports & Export',
    to: '/reports',
    icon: BarChart3,
    roles: [ROLES.ADMIN, ROLES.VIEWER],
    section: 'Reporting',
  },
  {
    label: 'GRI Content Index',
    to: '/reports/content-index',
    icon: FileCheck2,
    roles: [ROLES.ADMIN, ROLES.VIEWER],
    section: 'Reporting',
  },
  {
    label: 'Audit Log',
    to: '/audit',
    icon: ShieldAlert,
    roles: [ROLES.ADMIN, ROLES.VIEWER],
    section: 'Reporting',
  },
  {
    label: 'Emissions Calculator',
    to: '/tools/emissions',
    icon: Calculator,
    roles: [ROLES.ADMIN, ROLES.DATA_OWNER, ROLES.APPROVER, ROLES.VIEWER],
    section: 'Tools',
  },
];

export function AppShell() {
  const user = useAuthStore((s) => s.user);
  const setSession = useAuthStore((s) => s.setSession);
  const clearSession = useAuthStore((s) => s.clearSession);
  const selectedPeriodId = useUiStore((s) => s.selectedPeriodId);
  const setSelectedPeriodId = useUiStore((s) => s.setSelectedPeriodId);
  const mobileNavOpen = useUiStore((s) => s.mobileNavOpen);
  const setMobileNavOpen = useUiStore((s) => s.setMobileNavOpen);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const { data: periodsRes } = useQuery({
    queryKey: ['periods'],
    queryFn: () => cycleApi.listPeriods({ limit: 50 }),
    staleTime: 60_000,
  });

  const periods = useMemo(() => periodsRes?.data || [], [periodsRes]);

  useEffect(() => {
    const urlPeriod = searchParams.get('period');
    if (urlPeriod && urlPeriod !== selectedPeriodId) {
      setSelectedPeriodId(urlPeriod);
      return;
    }
    if (!selectedPeriodId && periods.length > 0) {
      const inProgress = periods.find((p) => p.period_status === 'In Progress');
      const chosen = (inProgress || periods[0])._id;
      setSelectedPeriodId(chosen);
    }
  }, [periods, selectedPeriodId, searchParams, setSelectedPeriodId]);

  const handlePeriodChange = (e) => {
    const nextId = e.target.value;
    setSelectedPeriodId(nextId);
    const next = new URLSearchParams(searchParams);
    if (nextId) next.set('period', nextId);
    else next.delete('period');
    setSearchParams(next, { replace: true });
  };

  const handleLogout = async () => {
    try {
      await authApi.logout();
    } finally {
      clearSession();
      navigate('/login');
    }
  };

  const userRoles = user?.roles || [];
  const isSuperAdmin = Boolean(user?.is_super_admin || userRoles.includes(ROLES.SUPER_ADMIN));
  const userOrgs = user?.organisations || [];
  const allowedNav = NAV_ITEMS.filter((item) => item.roles.some((r) => userRoles.includes(r)));

  const handleSwitchOrg = async (e) => {
    const nextOrgId = e.target.value;
    if (!nextOrgId || nextOrgId === user?.organization?.id) return;
    try {
      const data = await authApi.switchOrganisation({ organization_id: nextOrgId, read_only: isSuperAdmin });
      setSession({ user: data.user, accessToken: data.access_token });
      setSelectedPeriodId('');
    } catch {
      // Ignore if unauthorized
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface-muted">
      {user?.read_only_context ? (
        <div className="bg-amber-100 border-b border-amber-300 text-amber-900 px-4 py-1.5 text-xs font-semibold flex items-center justify-between">
          <span>
            Read-only Super Admin inspection context: {user?.organization?.organization_name} ({user?.organization?.organization_code})
          </span>
          <NavLink to="/super-admin/dashboard" className="underline hover:text-amber-950">
            Return to Super Admin Portal
          </NavLink>
        </div>
      ) : null}
      {/* Header */}
      <header className="h-16 bg-surface border-b border-line px-4 lg:px-6 flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileNavOpen(!mobileNavOpen)}
            className="lg:hidden p-2 rounded-input hover:bg-surface-muted"
            aria-label="Toggle navigation"
          >
            {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <div className="flex items-center gap-2.5">
            {user?.organization?.logo ? (
              <img
                src={user.organization.logo}
                alt={user.organization.organization_name}
                className="w-8 h-8 rounded-input object-contain border border-line bg-white"
              />
            ) : (
              <div className="w-8 h-8 rounded-input bg-brand-600 text-white font-bold flex items-center justify-center">
                {user?.organization?.organization_code?.charAt(0) || 'E'}
              </div>
            )}
            <div>
              <span className="font-bold text-ink-900 tracking-tight">
                {user?.organization?.organization_name || 'ESG Management'}
              </span>
              {user?.organization ? (
                <span className="hidden sm:inline-block ml-2 text-xs px-2 py-0.5 rounded bg-brand-50 text-brand-700 font-semibold">
                  {user.organization.organization_code}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {userOrgs.length > 1 ? (
            <select
              aria-label="Switch organisation"
              value={user?.organization?.id || ''}
              onChange={handleSwitchOrg}
              className="hidden md:block border border-line rounded-input px-2 py-1.5 text-xs bg-surface font-medium text-ink-900"
            >
              {userOrgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.organization_name} ({o.organization_code})
                </option>
              ))}
            </select>
          ) : null}
          {isSuperAdmin && !user?.read_only_context ? (
            <NavLink
              to="/super-admin/dashboard"
              className="hidden md:inline-flex items-center px-2.5 py-1.5 rounded-input text-xs font-semibold bg-ink-900 text-white hover:bg-ink-900/90"
            >
              Super Admin
            </NavLink>
          ) : null}
          {/* Global reporting period selector */}
          {periods.length > 0 ? (
            <div className="flex items-center gap-2">
              <label htmlFor="global-period-select" className="hidden md:inline text-xs font-medium text-ink-500">
                Period:
              </label>
              <select
                id="global-period-select"
                value={selectedPeriodId || ''}
                onChange={handlePeriodChange}
                className="border border-line rounded-input px-2.5 py-1.5 text-xs sm:text-sm bg-surface font-medium text-ink-900"
              >
                {periods.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.period_name} ({p.period_status})
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <NotificationBell />

          <NavLink
            to="/profile"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-input text-xs sm:text-sm hover:bg-surface-muted text-ink-900"
          >
            <UserCircle className="w-4 h-4 text-brand-600" aria-hidden="true" />
            <span className="hidden sm:inline font-medium">{user?.display_name}</span>
          </NavLink>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-input text-xs sm:text-sm text-ink-500 hover:text-brand-600 hover:bg-surface-muted"
            aria-label="Sign out"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex">
        {/* Sidebar */}
        <aside
          aria-label="Sidebar navigation"
          className={clsx(
            'w-64 bg-surface border-r border-line p-4 space-y-1 shrink-0',
            mobileNavOpen ? 'fixed inset-y-16 left-0 z-40 block shadow-lg' : 'hidden lg:block',
          )}
        >
          {allowedNav.map((item, idx) => {
            const prevSection = idx > 0 ? allowedNav[idx - 1].section : undefined;
            const showHeader = item.section && item.section !== prevSection;
            const Icon = item.icon;
            return (
              <React.Fragment key={item.to}>
                {showHeader ? (
                  <div className="pt-4 pb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-ink-500">
                    {item.section}
                  </div>
                ) : null}
                <NavLink
                  to={item.to}
                  end={item.to === '/reports'}
                  onClick={() => setMobileNavOpen(false)}
                  className={({ isActive }) =>
                    clsx(
                      'flex items-center gap-2.5 px-3 py-2 rounded-input text-sm font-medium transition-colors',
                      isActive
                        ? 'bg-brand-50 text-brand-600 font-semibold'
                        : 'text-ink-900 hover:bg-surface-muted',
                    )
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </NavLink>
              </React.Fragment>
            );
          })}
        </aside>

        {/* Main content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

