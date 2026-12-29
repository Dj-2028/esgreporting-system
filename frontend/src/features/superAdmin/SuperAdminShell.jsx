import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import {
  BookOpen,
  Building2,
  Flame,
  Gauge,
  LayoutDashboard,
  LogOut,
  Menu,
  PlusCircle,
  Settings,
  ShieldAlert,
  UserCircle,
  X,
} from 'lucide-react';
import { authApi } from '../../api/endpoints.js';
import { useAuthStore } from '../../store/authStore.js';

const SA_NAV = [
  { label: 'Platform Dashboard', to: '/super-admin/dashboard', icon: LayoutDashboard },
  { label: 'Organisations', to: '/super-admin/organisations', icon: Building2 },
  { label: 'Create Organisation', to: '/super-admin/organisations/new', icon: PlusCircle },
  { label: 'Global Standards', to: '/super-admin/standards', icon: BookOpen, section: 'Global Catalogue' },
  { label: 'Global KPI Templates', to: '/super-admin/kpi-templates', icon: Gauge, section: 'Global Catalogue' },
  { label: 'Emission Factors', to: '/super-admin/emission-factors', icon: Flame, section: 'Global Catalogue' },
  { label: 'Platform Audit Logs', to: '/super-admin/audit-logs', icon: ShieldAlert, section: 'Governance' },
  { label: 'Platform Settings', to: '/super-admin/settings', icon: Settings, section: 'Governance' },
];

export function SuperAdminShell() {
  const user = useAuthStore((s) => s.user);
  const clearSession = useAuthStore((s) => s.clearSession);
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    try {
      await authApi.logout();
    } finally {
      clearSession();
      navigate('/login');
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface-muted">
      <header className="h-16 bg-ink-900 text-white px-4 lg:px-6 flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileOpen((p) => !p)}
            className="lg:hidden p-2 rounded-input hover:bg-white/10"
            aria-label="Toggle navigation"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-input bg-brand-600 text-white font-bold flex items-center justify-center">
              S
            </div>
            <div>
              <span className="font-bold tracking-tight">ESG Platform Control</span>
              <span className="hidden sm:inline-block ml-2 text-[11px] px-2 py-0.5 rounded bg-brand-600/80 text-white font-semibold">
                Super Admin
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <NavLink
            to="/dashboard"
            className="hidden sm:inline-flex items-center px-2.5 py-1.5 rounded-input text-xs font-medium bg-white/10 hover:bg-white/20"
          >
            Tenant View
          </NavLink>
          <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm">
            <UserCircle className="w-4 h-4 text-brand-500" />
            <span className="hidden sm:inline font-medium">{user?.display_name}</span>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-input text-xs sm:text-sm hover:bg-white/10"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex">
        <aside
          aria-label="Super Admin navigation"
          className={clsx(
            'w-64 bg-surface border-r border-line p-4 space-y-1 shrink-0',
            mobileOpen ? 'fixed inset-y-16 left-0 z-40 block shadow-lg' : 'hidden lg:block',
          )}
        >
          {SA_NAV.map((item, idx) => {
            const prevSection = idx > 0 ? SA_NAV[idx - 1].section : undefined;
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
                  end={item.to === '/super-admin/organisations'}
                  onClick={() => setMobileOpen(false)}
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

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
