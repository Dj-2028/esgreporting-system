import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import clsx from 'clsx';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ExternalLink,
  Plus,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { authApi, superAdminApi } from '../../api/endpoints.js';
import { getFriendlyErrorMessage } from '../../lib/errors.js';
import { formatDate, formatDateTime } from '../../lib/formatters.js';
import { useAuthStore } from '../../store/authStore.js';
import { Button, ConfirmDialog, EmptyState, ErrorState, Skeleton } from '../../components/shared.jsx';

const ORG_STATUS_STYLES = {
  Active: 'bg-emerald-100 text-emerald-800',
  Suspended: 'bg-amber-100 text-amber-800',
  Archived: 'bg-gray-200 text-gray-700',
};

function OrgStatusBadge({ status }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold',
        ORG_STATUS_STYLES[status] || ORG_STATUS_STYLES.Active,
      )}
    >
      {status}
    </span>
  );
}

// ---------------------------------------------------------------------------
// 1. Platform Dashboard
// ---------------------------------------------------------------------------

export function PlatformDashboardPage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['sa-dashboard'],
    queryFn: () => superAdminApi.getDashboard(),
  });

  if (isLoading) return <Skeleton rows={6} />;
  if (error) return <ErrorState message={getFriendlyErrorMessage(error)} onRetry={() => refetch()} />;

  const s = data?.summary || {};
  const cards = [
    { label: 'Total Organisations', value: s.total_organisations ?? 0 },
    { label: 'Active Organisations', value: s.active_organisations ?? 0, tone: 'text-emerald-700' },
    { label: 'Suspended', value: s.suspended_organisations ?? 0, tone: 'text-amber-700' },
    { label: 'Total Users', value: s.total_users ?? 0 },
    { label: 'Active Periods', value: s.active_reporting_periods ?? 0 },
    { label: 'Pending Approvals', value: s.pending_approvals ?? 0, tone: 'text-brand-600' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink-900 tracking-tight">Platform Dashboard</h1>
          <p className="text-sm text-ink-500 mt-1">
            Monitor organisations, ESG reporting progress, and platform-wide activity.
          </p>
        </div>
        <Link
          to="/super-admin/organisations/new"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-input bg-brand-600 text-white text-sm font-medium hover:bg-brand-700"
        >
          <Plus className="w-4 h-4" /> Onboard Organisation
        </Link>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {cards.map((c) => (
          <div key={c.label} className="bg-surface border border-line rounded-card p-4 shadow-card">
            <div className="text-xs text-ink-500">{c.label}</div>
            <div className={clsx('text-2xl font-bold mt-1', c.tone || 'text-ink-900')}>{c.value}</div>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-surface border border-line rounded-card p-5 shadow-card space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-ink-900">Organisation ESG Progress</h2>
            <Link to="/super-admin/organisations" className="text-xs font-semibold text-brand-600 hover:underline">
              View all
            </Link>
          </div>
          <div className="space-y-3">
            {(data?.organisation_progress || []).map((o) => (
              <div key={o.id} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <Link to={`/super-admin/organisations/${o.id}`} className="font-semibold text-ink-900 hover:text-brand-600">
                    {o.organization_name} ({o.organization_code})
                  </Link>
                  <span className="text-ink-500">
                    {o.approved_records}/{o.total_records} approved ({o.completion_pct}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-gray-200 overflow-hidden">
                  <div className="h-full bg-brand-600 transition-all" style={{ width: `${o.completion_pct}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-surface border border-line rounded-card p-5 shadow-card space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-ink-900">Recent Platform Activity</h2>
            <Link to="/super-admin/audit-logs" className="text-xs font-semibold text-brand-600 hover:underline">
              Audit logs
            </Link>
          </div>
          <div className="divide-y divide-line text-xs max-h-80 overflow-y-auto">
            {(data?.recent_activity || []).map((a) => (
              <div key={a.id} className="py-2.5 flex items-start justify-between gap-2">
                <div>
                  <span className="font-semibold text-ink-900">{a.action_name}</span>{' '}
                  <span className="text-ink-500">on {a.entity_name}</span>
                  <div className="text-ink-500 mt-0.5">
                    {a.user?.display_name || 'System'}
                    {a.organization ? ` · ${a.organization.organization_code}` : ''}
                  </div>
                </div>
                <span className="text-ink-500 whitespace-nowrap">{formatDateTime(a.created_at)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Organisation Management List
// ---------------------------------------------------------------------------

export function OrganisationsListPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const { data: res, isLoading, error, refetch } = useQuery({
    queryKey: ['sa-orgs', { q, status, page }],
    queryFn: () =>
      superAdminApi.listOrganisations({
        page,
        limit: 20,
        ...(q.trim() ? { q: q.trim() } : {}),
        ...(status ? { status } : {}),
      }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, nextStatus }) =>
      superAdminApi.updateOrgStatus(id, { status: nextStatus, reason: `Changed via Super Admin portal` }),
    onSuccess: () => {
      toast.success('Organisation status updated');
      queryClient.invalidateQueries({ queryKey: ['sa-orgs'] });
      queryClient.invalidateQueries({ queryKey: ['sa-dashboard'] });
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const inspectMutation = useMutation({
    mutationFn: (orgId) => authApi.switchOrganisation({ organization_id: orgId, read_only: true }),
    onSuccess: (data) => {
      setSession({ user: data.user, accessToken: data.access_token });
      toast.success(`Entered ${data.user.organization?.organization_name} (read-only mode)`);
      navigate('/dashboard');
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (orgId) => superAdminApi.deleteOrganisation(orgId),
    onSuccess: (res) => {
      toast.success(`Deleted organisation "${res.organization_name}"`);
      setDeleteTarget(null);
      queryClient.invalidateQueries({ queryKey: ['sa-orgs'] });
      queryClient.invalidateQueries({ queryKey: ['sa-dashboard'] });
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const rows = res?.data || [];
  const meta = res?.meta || { page: 1, total_pages: 1, total: 0 };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink-900 tracking-tight">Organisations</h1>
          <p className="text-sm text-ink-500 mt-1">Manage tenant organisations, statuses, and read-only inspection.</p>
        </div>
        <Link
          to="/super-admin/organisations/new"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-input bg-brand-600 text-white text-sm font-medium hover:bg-brand-700"
        >
          <Plus className="w-4 h-4" /> Create Organisation
        </Link>
      </div>

      <div className="bg-surface border border-line rounded-card p-4 shadow-card flex flex-col sm:flex-row gap-3">
        <input
          type="search"
          placeholder="Search name, code, industry, country…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          className="flex-1 border border-line rounded-input px-3 py-2 text-sm"
        />
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="border border-line rounded-input px-3 py-2 text-sm bg-surface"
        >
          <option value="">All statuses</option>
          <option value="Active">Active</option>
          <option value="Suspended">Suspended</option>
          <option value="Archived">Archived</option>
        </select>
      </div>

      {isLoading ? (
        <Skeleton rows={5} />
      ) : error ? (
        <ErrorState message={getFriendlyErrorMessage(error)} onRetry={() => refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="No organisations found" description="Create your first tenant organisation." />
      ) : (
        <div className="bg-surface border border-line rounded-card shadow-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-line text-sm">
              <thead className="bg-surface-muted">
                <tr>
                  {[
                    'Organisation',
                    'Code',
                    'Industry',
                    'Country',
                    'Admin',
                    'Users',
                    'Progress',
                    'Status',
                    'Created',
                    'Actions',
                  ].map((h) => (
                    <th key={h} className="px-3 py-3 text-left text-xs font-semibold uppercase tracking-wider text-ink-500 whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line bg-surface">
                {rows.map((o) => (
                  <tr key={o.id} className="hover:bg-surface-muted/60">
                    <td className="px-3 py-3 font-semibold text-ink-900">
                      <Link to={`/super-admin/organisations/${o.id}`} className="hover:text-brand-600">
                        {o.organization_name}
                      </Link>
                    </td>
                    <td className="px-3 py-3 font-mono text-xs">{o.organization_code}</td>
                    <td className="px-3 py-3 text-xs text-ink-500">{o.industry || '—'}</td>
                    <td className="px-3 py-3 text-xs text-ink-500">{o.country || '—'}</td>
                    <td className="px-3 py-3 text-xs text-ink-900">{o.admin?.display_name || '—'}</td>
                    <td className="px-3 py-3 text-xs">{o.users_count}</td>
                    <td className="px-3 py-3 text-xs whitespace-nowrap">{o.reporting_progress_pct}%</td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <OrgStatusBadge status={o.status} />
                    </td>
                    <td className="px-3 py-3 text-xs text-ink-500 whitespace-nowrap">{formatDate(o.created_at)}</td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => inspectMutation.mutate(o.id)}
                          className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:underline"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Inspect
                        </button>
                        {o.status === 'Active' ? (
                          <button
                            type="button"
                            onClick={() => statusMutation.mutate({ id: o.id, nextStatus: 'Suspended' })}
                            className="font-medium text-amber-700 hover:underline"
                          >
                            Suspend
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => statusMutation.mutate({ id: o.id, nextStatus: 'Active' })}
                            className="font-medium text-emerald-700 hover:underline"
                          >
                            Activate
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(o)}
                          className="inline-flex items-center gap-1 font-medium text-red-700 hover:underline"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {meta.total_pages > 1 ? (
            <div className="flex items-center justify-between px-4 py-3 border-t border-line bg-surface-muted text-xs text-ink-500">
              <span>
                Page {meta.page} of {meta.total_pages} ({meta.total} total)
              </span>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</Button>
                <Button variant="secondary" size="sm" disabled={page >= meta.total_pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
        title="Delete Organisation"
        message={
          deleteTarget
            ? `Are you sure you want to permanently delete "${deleteTarget.organization_name}" (${deleteTarget.organization_code})? This will remove all its users, departments, KPIs, reporting periods, records, and evidence.`
            : ''
        }
        confirmLabel="Delete Permanently"
        variant="danger"
        loading={deleteMutation.isPending}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. 4-Step Organisation Onboarding Wizard
// ---------------------------------------------------------------------------

export function CreateOrganisationPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(1);

  const [form, setForm] = useState({
    organization_name: '',
    organization_code: '',
    industry: '',
    registration_number: '',
    country: '',
    address: '',
    website: '',
    logo: '',
    currency: 'USD',
    financial_year: 'Apr-Mar',
    reporting_frequency: 'Quarterly',
    emission_factor_source: 'UK DEFRA/DESNZ',
    reporting_boundary: 'Operational Control',
    selected_standards: [],
    kpi_template_ids: [],
    admin_name: '',
    admin_email: '',
    admin_designation: 'Sustainability Head',
    admin_password: '',
  });

  const { data: standards = [] } = useQuery({
    queryKey: ['sa-standards'],
    queryFn: () => superAdminApi.listStandards(),
  });
  const { data: templates = [] } = useQuery({
    queryKey: ['sa-kpi-templates'],
    queryFn: () => superAdminApi.listKpiTemplates(),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      superAdminApi.createOrganisation({
        organization_name: form.organization_name,
        organization_code: form.organization_code.toUpperCase(),
        industry: form.industry,
        registration_number: form.registration_number,
        country: form.country,
        address: form.address,
        website: form.website,
        logo: form.logo,
        reporting_settings: {
          currency: form.currency,
          financial_year: form.financial_year,
          reporting_frequency: form.reporting_frequency,
          emission_factor_source: form.emission_factor_source,
          reporting_boundary: form.reporting_boundary,
        },
        selected_standards: form.selected_standards,
        kpi_template_ids: form.kpi_template_ids,
        admin: form.admin_email
          ? {
              display_name: form.admin_name || form.admin_email.split('@')[0],
              email: form.admin_email,
              designation: form.admin_designation,
              ...(form.admin_password ? { password: form.admin_password } : {}),
            }
          : undefined,
      }),
    onSuccess: (res) => {
      toast.success(`Organisation "${res.organization.organization_name}" onboarded!`);
      queryClient.invalidateQueries({ queryKey: ['sa-orgs'] });
      queryClient.invalidateQueries({ queryKey: ['sa-dashboard'] });
      navigate(`/super-admin/organisations/${res.organization._id || res.organization.id}`);
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const toggleId = (field, id) => {
    setForm((prev) => ({
      ...prev,
      [field]: prev[field].includes(id) ? prev[field].filter((x) => x !== id) : [...prev[field], id],
    }));
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold text-ink-900 tracking-tight">Onboard New Organisation</h1>
        <p className="text-sm text-ink-500 mt-1">Step {step} of 4</p>
      </div>

      <div className="grid grid-cols-4 gap-2 text-xs font-semibold">
        {['1. Organisation', '2. ESG Config', '3. Org Admin', '4. Review'].map((label, idx) => (
          <div
            key={label}
            className={clsx(
              'px-3 py-2 rounded-input text-center border',
              step === idx + 1
                ? 'bg-brand-600 text-white border-brand-600'
                : step > idx + 1
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-surface text-ink-500 border-line',
            )}
          >
            {label}
          </div>
        ))}
      </div>

      <div className="bg-surface border border-line rounded-card p-6 shadow-card space-y-4 text-sm">
        {step === 1 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <input placeholder="Organisation name *" value={form.organization_name} onChange={(e) => setForm({ ...form, organization_name: e.target.value })} className="border border-line rounded-input px-3 py-2" />
            <input placeholder="Unique code (e.g. ACME) *" value={form.organization_code} onChange={(e) => setForm({ ...form, organization_code: e.target.value.toUpperCase() })} className="border border-line rounded-input px-3 py-2 font-mono" />
            <input placeholder="Industry / sector" value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} className="border border-line rounded-input px-3 py-2" />
            <input placeholder="Registration number" value={form.registration_number} onChange={(e) => setForm({ ...form, registration_number: e.target.value })} className="border border-line rounded-input px-3 py-2" />
            <input placeholder="Country" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} className="border border-line rounded-input px-3 py-2" />
            <input placeholder="Website URL" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} className="border border-line rounded-input px-3 py-2" />
            <input placeholder="HQ Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="border border-line rounded-input px-3 py-2 sm:col-span-2" />
            <input placeholder="Logo URL (optional)" value={form.logo} onChange={(e) => setForm({ ...form, logo: e.target.value })} className="border border-line rounded-input px-3 py-2 sm:col-span-2" />
          </div>
        ) : step === 2 ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <input placeholder="Currency (e.g. USD, INR)" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} className="border border-line rounded-input px-3 py-2" />
              <input placeholder="Financial year (e.g. Apr-Mar)" value={form.financial_year} onChange={(e) => setForm({ ...form, financial_year: e.target.value })} className="border border-line rounded-input px-3 py-2" />
              <select value={form.reporting_frequency} onChange={(e) => setForm({ ...form, reporting_frequency: e.target.value })} className="border border-line rounded-input px-3 py-2 bg-surface">
                <option value="Monthly">Monthly</option>
                <option value="Quarterly">Quarterly</option>
                <option value="Annual">Annual</option>
              </select>
              <select value={form.emission_factor_source} onChange={(e) => setForm({ ...form, emission_factor_source: e.target.value })} className="border border-line rounded-input px-3 py-2 bg-surface">
                {['UK DEFRA/DESNZ', 'US EPA', 'US EPA eGRID', 'Indian CEA', 'IPCC'].map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <select value={form.reporting_boundary} onChange={(e) => setForm({ ...form, reporting_boundary: e.target.value })} className="border border-line rounded-input px-3 py-2 bg-surface sm:col-span-2">
                {['Operational Control', 'Financial Control', 'Equity Share'].map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>
            <div>
              <div className="text-xs font-semibold uppercase text-ink-500 mb-2">Applicable ESG Standards</div>
              <div className="flex flex-wrap gap-2">
                {standards.map((st) => (
                  <label key={st._id} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-input border border-line bg-surface-muted text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.selected_standards.includes(st._id)}
                      onChange={() => toggleId('selected_standards', st._id)}
                    />
                    {st.standard_code}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold uppercase text-ink-500 mb-2">Initial KPI Templates</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
                {templates.map((t) => (
                  <label key={t._id} className="flex items-center gap-2 p-2 rounded border border-line bg-surface-muted text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.kpi_template_ids.includes(t._id)}
                      onChange={() => toggleId('kpi_template_ids', t._id)}
                    />
                    <span className="font-mono font-semibold">{t.kpi_code}</span>
                    <span className="truncate">{t.kpi_name}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        ) : step === 3 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <input placeholder="Admin full name *" value={form.admin_name} onChange={(e) => setForm({ ...form, admin_name: e.target.value })} className="border border-line rounded-input px-3 py-2" />
            <input placeholder="Admin email *" type="email" value={form.admin_email} onChange={(e) => setForm({ ...form, admin_email: e.target.value })} className="border border-line rounded-input px-3 py-2" />
            <input placeholder="Designation" value={form.admin_designation} onChange={(e) => setForm({ ...form, admin_designation: e.target.value })} className="border border-line rounded-input px-3 py-2" />
            <input placeholder="Initial password (optional, min 10 chars)" type="password" value={form.admin_password} onChange={(e) => setForm({ ...form, admin_password: e.target.value })} className="border border-line rounded-input px-3 py-2" />
          </div>
        ) : (
          <div className="space-y-2 text-sm">
            <h3 className="font-semibold text-ink-900">Review Onboarding Details</h3>
            <p><strong>Organisation:</strong> {form.organization_name} ({form.organization_code})</p>
            <p><strong>Industry / Country:</strong> {form.industry || '—'} / {form.country || '—'}</p>
            <p><strong>Currency / FY / Frequency:</strong> {form.currency} · {form.financial_year} · {form.reporting_frequency}</p>
            <p><strong>Emission Factor Source:</strong> {form.emission_factor_source}</p>
            <p><strong>Selected Standards:</strong> {form.selected_standards.length}</p>
            <p><strong>Initial KPI Templates:</strong> {form.kpi_template_ids.length}</p>
            <p><strong>Organisation Admin:</strong> {form.admin_name || '—'} ({form.admin_email || 'None'})</p>
          </div>
        )}

        <div className="flex justify-between pt-4 border-t border-line">
          <Button variant="secondary" disabled={step === 1} onClick={() => setStep((s) => Math.max(1, s - 1))}>
            Back
          </Button>
          {step < 4 ? (
            <Button
              variant="primary"
              icon={ArrowRight}
              disabled={step === 1 && (!form.organization_name.trim() || !form.organization_code.trim())}
              onClick={() => setStep((s) => s + 1)}
            >
              Next
            </Button>
          ) : (
            <Button variant="primary" icon={CheckCircle2} loading={createMutation.isPending} onClick={() => createMutation.mutate()}>
              Activate Organisation
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Organisation Details & Admin Management
// ---------------------------------------------------------------------------

export function OrganisationDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [adminForm, setAdminForm] = useState({ display_name: '', email: '', designation: 'Organisation Admin' });
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const { data: org, isLoading, error, refetch } = useQuery({
    queryKey: ['sa-org', id],
    queryFn: () => superAdminApi.getOrganisation(id),
  });

  const addAdminMutation = useMutation({
    mutationFn: () => superAdminApi.assignAdmin(id, adminForm),
    onSuccess: () => {
      toast.success('Organisation Admin assigned');
      setAdminForm({ display_name: '', email: '', designation: 'Organisation Admin' });
      queryClient.invalidateQueries({ queryKey: ['sa-org', id] });
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: () => superAdminApi.deleteOrganisation(id),
    onSuccess: (res) => {
      toast.success(`Deleted organisation "${res.organization_name}"`);
      queryClient.invalidateQueries({ queryKey: ['sa-orgs'] });
      queryClient.invalidateQueries({ queryKey: ['sa-dashboard'] });
      navigate('/super-admin/organisations');
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  if (isLoading) return <Skeleton rows={6} />;
  if (error) return <ErrorState message={getFriendlyErrorMessage(error)} onRetry={() => refetch()} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-input bg-brand-50 text-brand-600 flex items-center justify-center">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-ink-900">{org.organization_name}</h1>
            <p className="text-xs text-ink-500 font-mono">
              {org.organization_code} · {org.industry || 'General'} · {org.country || '—'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <OrgStatusBadge status={org.status} />
          <Button
            variant="danger"
            size="sm"
            icon={Trash2}
            onClick={() => setConfirmDeleteOpen(true)}
          >
            Delete Organisation
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
        title="Delete Organisation"
        message={`Are you sure you want to permanently delete "${org.organization_name}" (${org.organization_code})? This will remove all its users, departments, KPIs, reporting periods, records, and evidence.`}
        confirmLabel="Delete Permanently"
        variant="danger"
        loading={deleteMutation.isPending}
      />

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          ['Members', org.counts?.members ?? 0],
          ['Departments', org.counts?.departments ?? 0],
          ['Business Units', org.counts?.business_units ?? 0],
          ['Facilities', org.counts?.facilities ?? 0],
          ['KPIs', org.counts?.kpis ?? 0],
          ['Periods', org.counts?.periods ?? 0],
        ].map(([label, val]) => (
          <div key={label} className="bg-surface border border-line rounded-card p-3.5 shadow-card">
            <div className="text-xs text-ink-500">{label}</div>
            <div className="text-xl font-bold mt-1">{val}</div>
          </div>
        ))}
      </div>

      <div className="bg-surface border border-line rounded-card p-5 shadow-card space-y-4">
        <h2 className="text-base font-semibold text-ink-900 flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-brand-600" /> Assign Organisation Admin
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input placeholder="Full name" value={adminForm.display_name} onChange={(e) => setAdminForm({ ...adminForm, display_name: e.target.value })} className="border border-line rounded-input px-3 py-2 text-sm" />
          <input placeholder="Email" type="email" value={adminForm.email} onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })} className="border border-line rounded-input px-3 py-2 text-sm" />
          <input placeholder="Designation" value={adminForm.designation} onChange={(e) => setAdminForm({ ...adminForm, designation: e.target.value })} className="border border-line rounded-input px-3 py-2 text-sm" />
          <Button variant="primary" disabled={!adminForm.email} loading={addAdminMutation.isPending} onClick={() => addAdminMutation.mutate()}>
            Assign Admin
          </Button>
        </div>
        <div className="divide-y divide-line text-sm pt-2">
          {(org.members || []).map((m) => (
            <div key={m.id} className="py-2 flex items-center justify-between">
              <div>
                <span className="font-medium text-ink-900">{m.user?.display_name || '—'}</span>{' '}
                <span className="text-xs text-ink-500">({m.user?.email})</span>
              </div>
              <span className="text-xs px-2 py-0.5 rounded bg-brand-50 text-brand-700 font-semibold">{m.role}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. Global Standards, KPI Templates, Emission Factors, Audit & Settings
// ---------------------------------------------------------------------------

export function GlobalStandardsPage() {
  const { data: standards = [], isLoading } = useQuery({
    queryKey: ['sa-standards'],
    queryFn: () => superAdminApi.listStandards(),
  });
  if (isLoading) return <Skeleton rows={5} />;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-ink-900">Global ESG Standards &amp; Methodologies</h1>
      <div className="bg-surface border border-line rounded-card shadow-card overflow-hidden">
        <table className="min-w-full divide-y divide-line text-sm">
          <thead className="bg-surface-muted">
            <tr>
              {['Code', 'Name', 'Category', 'Version', 'Issuing Body', 'Status'].map((h) => (
                <th key={h} className="px-4 py-3 text-left text-xs font-semibold uppercase text-ink-500">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {standards.map((s) => (
              <tr key={s._id}>
                <td className="px-4 py-3 font-mono font-semibold">{s.standard_code}</td>
                <td className="px-4 py-3 font-medium">{s.standard_name}</td>
                <td className="px-4 py-3 text-xs">{s.category === 'methodology' ? 'Methodology' : 'Reporting Standard'}</td>
                <td className="px-4 py-3 text-xs">{s.version_label}</td>
                <td className="px-4 py-3 text-xs text-ink-500">{s.issuing_body}</td>
                <td className="px-4 py-3 text-xs">{s.is_active ? 'Active' : 'Inactive'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function GlobalKpiTemplatesPage() {
  const { data: templates = [], isLoading } = useQuery({
    queryKey: ['sa-kpi-templates'],
    queryFn: () => superAdminApi.listKpiTemplates(),
  });
  if (isLoading) return <Skeleton rows={5} />;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-ink-900">Global KPI Templates</h1>
      <div className="bg-surface border border-line rounded-card shadow-card overflow-hidden">
        <table className="min-w-full divide-y divide-line text-sm">
          <thead className="bg-surface-muted">
            <tr>
              {['Code', 'KPI Name', 'Pillar', 'Unit', 'Frequency', 'Disclosure'].map((h) => (
                <th key={h} className="px-4 py-3 text-left text-xs font-semibold uppercase text-ink-500">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {templates.map((t) => (
              <tr key={t._id}>
                <td className="px-4 py-3 font-mono font-semibold">{t.kpi_code}</td>
                <td className="px-4 py-3">{t.kpi_name}</td>
                <td className="px-4 py-3 text-xs">{t.pillar_code}</td>
                <td className="px-4 py-3 text-xs">{t.unit_of_measurement}</td>
                <td className="px-4 py-3 text-xs">{t.frequency}</td>
                <td className="px-4 py-3 text-xs text-brand-700 font-semibold">{t.disclosure_code || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function EmissionFactorsPage() {
  const [source, setSource] = useState('');
  const { data: res, isLoading } = useQuery({
    queryKey: ['sa-ef', source],
    queryFn: () => superAdminApi.listEmissionFactors({ ...(source ? { source } : {}), limit: 50 }),
  });
  const rows = res?.data || [];
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-ink-900">Emission Factor Library</h1>
        <select value={source} onChange={(e) => setSource(e.target.value)} className="border border-line rounded-input px-3 py-2 text-sm bg-surface">
          <option value="">All sources</option>
          {['UK DEFRA/DESNZ', 'US EPA', 'US EPA eGRID', 'Indian CEA', 'IPCC'].map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>
      {isLoading ? (
        <Skeleton rows={5} />
      ) : (
        <div className="bg-surface border border-line rounded-card shadow-card overflow-hidden">
          <table className="min-w-full divide-y divide-line text-sm">
            <thead className="bg-surface-muted">
              <tr>
                {['Source', 'Version', 'Code', 'Activity', 'Scope', 'Unit', 'kg CO2e / Unit', 'Region', 'Year'].map((h) => (
                  <th key={h} className="px-3 py-3 text-left text-xs font-semibold uppercase text-ink-500 whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((ef) => (
                <tr key={ef._id}>
                  <td className="px-3 py-3 font-medium whitespace-nowrap">{ef.source}</td>
                  <td className="px-3 py-3 text-xs">{ef.version}</td>
                  <td className="px-3 py-3 font-mono text-xs">{ef.factor_code}</td>
                  <td className="px-3 py-3 text-xs">{ef.activity_name}</td>
                  <td className="px-3 py-3 text-xs">{ef.scope}</td>
                  <td className="px-3 py-3 text-xs">{ef.activity_unit}</td>
                  <td className="px-3 py-3 font-semibold text-xs">{ef.kg_co2e_per_unit}</td>
                  <td className="px-3 py-3 text-xs text-ink-500">{ef.region}</td>
                  <td className="px-3 py-3 text-xs">{ef.effective_year}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function PlatformAuditLogsPage() {
  const { data: res, isLoading } = useQuery({
    queryKey: ['sa-audit'],
    queryFn: () => superAdminApi.listAuditLogs({ limit: 50 }),
  });
  const rows = res?.data || [];
  if (isLoading) return <Skeleton rows={6} />;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-ink-900">Platform Audit Logs</h1>
      <div className="bg-surface border border-line rounded-card shadow-card overflow-hidden">
        <table className="min-w-full divide-y divide-line text-xs">
          <thead className="bg-surface-muted">
            <tr>
              {['Time', 'Action', 'Entity', 'Actor', 'Organisation'].map((h) => (
                <th key={h} className="px-4 py-3 text-left font-semibold uppercase text-ink-500">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-3 whitespace-nowrap">{formatDateTime(r.created_at)}</td>
                <td className="px-4 py-3 font-semibold">{r.action_name}</td>
                <td className="px-4 py-3">{r.entity_name}</td>
                <td className="px-4 py-3">{r.user?.display_name || 'System'}</td>
                <td className="px-4 py-3">{r.organization?.organization_code || 'PLATFORM'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function PlatformSettingsPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-ink-900">Platform Settings</h1>
      <div className="bg-surface border border-line rounded-card p-6 shadow-card text-sm space-y-2">
        <p><strong>Tenant Isolation:</strong> Enforced strictly server-side via JWT organisation context and validated <code>OrganisationMembership</code>.</p>
        <p><strong>Super Admin Inspection:</strong> Read-only by default (<code>read_only: true</code>) and logged as <code>SUPER_ADMIN_ACCESS</code> in the platform audit trail.</p>
        <p><strong>Global Reference Data:</strong> Managed centrally under Global Standards, KPI Templates, and Emission Factor Library without altering historical approved reports.</p>
        <p><strong>Account Deactivation:</strong> Organisations are suspended or archived rather than permanently deleted so ESG audit history is preserved.</p>
      </div>
    </div>
  );
}
