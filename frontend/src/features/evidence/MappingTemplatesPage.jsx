import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import clsx from 'clsx';
import {
  Archive,
  CheckCircle2,
  Copy,
  Eye,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { evidenceMgmtApi, masterApi } from '../../api/endpoints.js';
import { ROLES } from '../../lib/constants.js';
import { getFriendlyErrorMessage } from '../../lib/errors.js';
import { formatDateTime } from '../../lib/formatters.js';
import { useAuthStore } from '../../store/authStore.js';
import { Button, EmptyState, ErrorState, Skeleton } from '../../components/shared.jsx';
import { EVIDENCE_DOC_TYPES, LocalFilePreviewModal } from './evidenceShared.jsx';

const SCOPE_STYLES = {
  Global: 'bg-purple-100 text-purple-800',
  Organisation: 'bg-blue-100 text-blue-800',
  Department: 'bg-emerald-100 text-emerald-800',
};

const EMPTY_RULE = {
  source_column: '',
  aliases: '',
  kpi_code: '',
  pillar_code: 'E',
  data_type: 'number',
  unit: '',
  extraction_rule: '',
};

export function MappingTemplatesPage() {
  const queryClient = useQueryClient();
  const userRoles = useAuthStore((s) => s.user?.roles || []);
  const isSuperAdmin = userRoles.includes(ROLES.SUPER_ADMIN);
  const canManage =
    isSuperAdmin ||
    userRoles.includes(ROLES.ADMIN) ||
    userRoles.includes(ROLES.ORG_ADMIN);
  const canCreate = canManage || userRoles.includes(ROLES.DATA_OWNER);

  const [q, setQ] = useState('');
  const [scopeFilter, setScopeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [docTypeFilter, setDocTypeFilter] = useState('');
  const [pillarFilter, setPillarFilter] = useState('');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [detailTarget, setDetailTarget] = useState(null);
  const [detailTab, setDetailTab] = useState('rules');
  const [previewFile, setPreviewFile] = useState(null);

  const [form, setForm] = useState({
    template_name: '',
    description: '',
    scope: isSuperAdmin ? 'Global' : 'Organisation',
    department_id: '',
    document_type: 'Electricity Bill',
    supported_formats: ['csv', 'xlsx', 'pdf'],
    pdf_layout_hints: '',
    rules: [{ ...EMPTY_RULE }],
  });

  const [importFile, setImportFile] = useState(null);
  const [importName, setImportName] = useState('');
  const [importDocType, setImportDocType] = useState('Other Supporting Evidence');

  const { data: deptsRes } = useQuery({
    queryKey: ['departments', 'all'],
    queryFn: () => masterApi.listDepartments({ limit: 100 }),
  });
  const departments = deptsRes?.data || [];

  const { data: res, isLoading, error, refetch } = useQuery({
    queryKey: ['mapping-templates', { q, scopeFilter, statusFilter, docTypeFilter, pillarFilter, page }],
    queryFn: () =>
      evidenceMgmtApi.listTemplates({
        page,
        limit: 20,
        ...(q.trim() ? { q: q.trim() } : {}),
        ...(scopeFilter ? { scope: scopeFilter } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(docTypeFilter ? { document_type: docTypeFilter } : {}),
        ...(pillarFilter ? { pillar_code: pillarFilter } : {}),
      }),
  });

  const { data: usageRes } = useQuery({
    queryKey: ['mapping-template-usage', detailTarget?.id],
    queryFn: () => evidenceMgmtApi.listTemplateUsage(detailTarget.id, { limit: 20 }),
    enabled: Boolean(detailTarget && detailTab === 'usage'),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['mapping-templates'] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      evidenceMgmtApi.createTemplate({
        template_name: form.template_name,
        description: form.description,
        scope: form.scope,
        department_id: form.department_id || null,
        document_type: form.document_type,
        supported_formats: form.supported_formats,
        pdf_layout_hints: form.pdf_layout_hints
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        mapping_rules: form.rules
          .filter((r) => r.source_column.trim())
          .map((r) => ({
            source_column: r.source_column.trim(),
            aliases: r.aliases
              .split(',')
              .map((a) => a.trim())
              .filter(Boolean),
            kpi_code: r.kpi_code.trim().toUpperCase(),
            pillar_code: r.pillar_code,
            data_type: r.data_type,
            unit: r.unit.trim(),
            extraction_rule: r.extraction_rule.trim(),
          })),
      }),
    onSuccess: () => {
      toast.success('Mapping template saved');
      setCreateOpen(false);
      setForm({
        template_name: '',
        description: '',
        scope: isSuperAdmin ? 'Global' : 'Organisation',
        department_id: '',
        document_type: 'Electricity Bill',
        supported_formats: ['csv', 'xlsx', 'pdf'],
        pdf_layout_hints: '',
        rules: [{ ...EMPTY_RULE }],
      });
      invalidate();
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const importMutation = useMutation({
    mutationFn: () =>
      evidenceMgmtApi.importTemplateFile(importFile, {
        template_name: importName || undefined,
        document_type: importDocType,
      }),
    onSuccess: () => {
      toast.success('Template imported into library');
      setImportOpen(false);
      setImportFile(null);
      setImportName('');
      invalidate();
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const duplicateMutation = useMutation({
    mutationFn: (id) => evidenceMgmtApi.duplicateTemplate(id),
    onSuccess: () => {
      toast.success('Template duplicated');
      invalidate();
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const archiveMutation = useMutation({
    mutationFn: ({ id, archive }) =>
      archive ? evidenceMgmtApi.archiveTemplate(id) : evidenceMgmtApi.restoreTemplate(id),
    onSuccess: () => {
      toast.success('Template status updated');
      invalidate();
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const approveMutation = useMutation({
    mutationFn: (id) => evidenceMgmtApi.approveTemplate(id),
    onSuccess: () => {
      toast.success('Template approved');
      invalidate();
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const rows = res?.data || [];
  const meta = res?.meta || { page: 1, total_pages: 1, total: 0 };

  const updateRule = (idx, key, val) => {
    setForm((prev) => ({
      ...prev,
      rules: prev.rules.map((r, i) => (i === idx ? { ...r, [key]: val } : r)),
    }));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink-900 tracking-tight">Mapping Template Library</h1>
          <p className="text-sm text-ink-500 mt-1">
            Save, version, preview, and reuse bulk evidence mapping rules without re-uploading template files.
          </p>
        </div>
        {canCreate ? (
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" icon={Upload} onClick={() => setImportOpen(true)}>
              Import CSV/XLSX
            </Button>
            <Button variant="primary" size="sm" icon={Plus} onClick={() => setCreateOpen(true)}>
              Create Template
            </Button>
          </div>
        ) : null}
      </div>

      {/* Filters */}
      <div className="bg-surface border border-line rounded-card p-4 shadow-card grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <input
          type="search"
          placeholder="Search name, code, KPI…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          className="border border-line rounded-input px-3 py-2 text-sm"
        />
        <select value={scopeFilter} onChange={(e) => { setScopeFilter(e.target.value); setPage(1); }} className="border border-line rounded-input px-3 py-2 text-sm bg-surface">
          <option value="">All scopes</option>
          <option value="Global">Global</option>
          <option value="Organisation">Organisation</option>
          <option value="Department">Department</option>
        </select>
        <select value={docTypeFilter} onChange={(e) => { setDocTypeFilter(e.target.value); setPage(1); }} className="border border-line rounded-input px-3 py-2 text-sm bg-surface">
          <option value="">All document types</option>
          {EVIDENCE_DOC_TYPES.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
        <select value={pillarFilter} onChange={(e) => { setPillarFilter(e.target.value); setPage(1); }} className="border border-line rounded-input px-3 py-2 text-sm bg-surface">
          <option value="">All pillars</option>
          <option value="E">Environmental (E)</option>
          <option value="S">Social (S)</option>
          <option value="G">Governance (G)</option>
        </select>
        <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className="border border-line rounded-input px-3 py-2 text-sm bg-surface">
          <option value="">All statuses</option>
          <option value="Active">Active</option>
          <option value="Draft">Draft</option>
          <option value="Archived">Archived</option>
        </select>
      </div>

      {/* Table */}
      {isLoading ? (
        <Skeleton rows={5} />
      ) : error ? (
        <ErrorState message={getFriendlyErrorMessage(error)} onRetry={() => refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No mapping templates yet"
          description="Create a template manually, import a CSV/XLSX mapping file, or save one from Mapping Review."
        />
      ) : (
        <div className="bg-surface border border-line rounded-card shadow-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-line text-sm">
              <thead className="bg-surface-muted">
                <tr>
                  {['Template', 'Scope', 'Document Type', 'Rules', 'Version', 'Uses', 'Status', 'Actions'].map((h) => (
                    <th key={h} className="px-3 py-3 text-left text-xs font-semibold uppercase tracking-wider text-ink-500 whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line bg-surface">
                {rows.map((t) => (
                  <tr key={t.id} className="hover:bg-surface-muted/60">
                    <td className="px-3 py-3">
                      <div className="font-semibold text-ink-900">{t.template_name}</div>
                      <div className="text-xs font-mono text-ink-500">{t.template_code}</div>
                    </td>
                    <td className="px-3 py-3">
                      <span className={clsx('px-2 py-0.5 rounded-full text-xs font-semibold', SCOPE_STYLES[t.scope] || SCOPE_STYLES.Organisation)}>
                        {t.scope}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-xs">{t.document_type}</td>
                    <td className="px-3 py-3 text-xs font-semibold">{t.rules_count}</td>
                    <td className="px-3 py-3 text-xs font-mono">v{t.version}</td>
                    <td className="px-3 py-3 text-xs">{t.usage_count || 0}</td>
                    <td className="px-3 py-3">
                      <span className={clsx('px-2 py-0.5 rounded-full text-xs font-semibold', t.status === 'Archived' ? 'bg-gray-200 text-gray-700' : 'bg-emerald-100 text-emerald-800')}>
                        {t.status}
                      </span>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 text-xs">
                        <Button variant="secondary" size="sm" icon={Eye} onClick={() => { setDetailTarget(t); setDetailTab('rules'); }}>
                          Preview
                        </Button>
                        {canCreate ? (
                          <button type="button" onClick={() => duplicateMutation.mutate(t.id)} title="Duplicate" className="p-1.5 rounded hover:bg-gray-100">
                            <Copy className="w-4 h-4" />
                          </button>
                        ) : null}
                        {canManage && !t.is_approved && (t.scope !== 'Global' || isSuperAdmin) ? (
                          <button type="button" onClick={() => approveMutation.mutate(t.id)} title="Approve template" className="p-1.5 rounded hover:bg-emerald-50 text-emerald-700">
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                        ) : null}
                        {canManage && (t.scope !== 'Global' || isSuperAdmin) ? (
                          <button
                            type="button"
                            onClick={() => archiveMutation.mutate({ id: t.id, archive: t.status !== 'Archived' })}
                            title={t.status === 'Archived' ? 'Restore' : 'Archive'}
                            className="p-1.5 rounded hover:bg-gray-100 text-ink-500"
                          >
                            {t.status === 'Archived' ? <RotateCcw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {meta.total_pages > 1 ? (
            <div className="flex items-center justify-between px-4 py-3 border-t border-line bg-surface-muted text-xs text-ink-500">
              <span>Page {meta.page} of {meta.total_pages} ({meta.total} total)</span>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</Button>
                <Button variant="secondary" size="sm" disabled={page >= meta.total_pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Create Template Modal */}
      {createOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="bg-surface border border-line rounded-card shadow-card max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-line bg-surface-muted">
              <h2 className="text-base font-semibold text-ink-900">Create Mapping Template</h2>
              <button type="button" onClick={() => setCreateOpen(false)} className="p-1 rounded hover:bg-gray-200"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input placeholder="Template name *" value={form.template_name} onChange={(e) => setForm({ ...form, template_name: e.target.value })} className="border border-line rounded-input px-3 py-2" />
                <select value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })} className="border border-line rounded-input px-3 py-2 bg-surface">
                  {isSuperAdmin ? <option value="Global">Global</option> : null}
                  <option value="Organisation">Organisation</option>
                  <option value="Department">Department</option>
                </select>
                <select value={form.document_type} onChange={(e) => setForm({ ...form, document_type: e.target.value })} className="border border-line rounded-input px-3 py-2 bg-surface">
                  {EVIDENCE_DOC_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
                <select value={form.department_id} onChange={(e) => setForm({ ...form, department_id: e.target.value })} className="border border-line rounded-input px-3 py-2 bg-surface">
                  <option value="">No specific department</option>
                  {departments.map((d) => <option key={d._id} value={d._id}>{d.department_name}</option>)}
                </select>
                <input placeholder="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="border border-line rounded-input px-3 py-2 sm:col-span-2" />
                <input placeholder="PDF layout hints (comma-separated, optional)" value={form.pdf_layout_hints} onChange={(e) => setForm({ ...form, pdf_layout_hints: e.target.value })} className="border border-line rounded-input px-3 py-2 sm:col-span-2" />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-500">Mapping Rules</h3>
                  <Button variant="secondary" size="sm" icon={Plus} onClick={() => setForm((p) => ({ ...p, rules: [...p.rules, { ...EMPTY_RULE }] }))}>
                    Add Rule
                  </Button>
                </div>
                {form.rules.map((rule, idx) => (
                  <div key={idx} className="p-3 rounded border border-line bg-surface-muted grid grid-cols-1 sm:grid-cols-6 gap-2 items-center">
                    <input placeholder="Source column *" value={rule.source_column} onChange={(e) => updateRule(idx, 'source_column', e.target.value)} className="border border-line rounded-input px-2.5 py-1.5 text-xs sm:col-span-2 bg-white" />
                    <input placeholder="KPI code (e.g. ENV-01)" value={rule.kpi_code} onChange={(e) => updateRule(idx, 'kpi_code', e.target.value)} className="border border-line rounded-input px-2.5 py-1.5 text-xs font-mono bg-white" />
                    <input placeholder="Unit (e.g. kWh)" value={rule.unit} onChange={(e) => updateRule(idx, 'unit', e.target.value)} className="border border-line rounded-input px-2.5 py-1.5 text-xs bg-white" />
                    <select value={rule.pillar_code} onChange={(e) => updateRule(idx, 'pillar_code', e.target.value)} className="border border-line rounded-input px-2 py-1.5 text-xs bg-white">
                      <option value="E">E</option><option value="S">S</option><option value="G">G</option><option value="GEN">GEN</option>
                    </select>
                    <button type="button" disabled={form.rules.length === 1} onClick={() => setForm((p) => ({ ...p, rules: p.rules.filter((_, i) => i !== idx) }))} className="p-1.5 text-red-700 hover:bg-red-50 rounded disabled:opacity-40 justify-self-end">
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <input placeholder="Aliases (comma-separated)" value={rule.aliases} onChange={(e) => updateRule(idx, 'aliases', e.target.value)} className="border border-line rounded-input px-2.5 py-1.5 text-xs sm:col-span-3 bg-white" />
                    <input placeholder="Extraction rule / regex hint" value={rule.extraction_rule} onChange={(e) => updateRule(idx, 'extraction_rule', e.target.value)} className="border border-line rounded-input px-2.5 py-1.5 text-xs sm:col-span-3 bg-white" />
                  </div>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-3 border-t border-line bg-surface-muted">
              <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button variant="primary" disabled={!form.template_name.trim()} loading={createMutation.isPending} onClick={() => createMutation.mutate()}>
                Save Template
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Import Template Modal */}
      {importOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="bg-surface border border-line rounded-card shadow-card max-w-md w-full p-5 space-y-4 text-sm">
            <h2 className="text-base font-semibold text-ink-900">Import CSV/XLSX Mapping Template</h2>
            <input placeholder="Template name (optional)" value={importName} onChange={(e) => setImportName(e.target.value)} className="w-full border border-line rounded-input px-3 py-2" />
            <select value={importDocType} onChange={(e) => setImportDocType(e.target.value)} className="w-full border border-line rounded-input px-3 py-2 bg-surface">
              {EVIDENCE_DOC_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <div className="flex items-center gap-2">
              <input type="file" accept=".csv,.xlsx" onChange={(e) => setImportFile(e.target.files?.[0] || null)} className="flex-1 text-xs" />
              {importFile ? (
                <Button variant="secondary" size="sm" icon={Eye} onClick={() => setPreviewFile(importFile)}>
                  Preview
                </Button>
              ) : null}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setImportOpen(false)}>Cancel</Button>
              <Button variant="primary" disabled={!importFile} loading={importMutation.isPending} onClick={() => importMutation.mutate()}>
                Import
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Detail & Preview Modal */}
      {detailTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="bg-surface border border-line rounded-card shadow-card max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-line bg-surface-muted">
              <div>
                <h2 className="text-base font-semibold text-ink-900">{detailTarget.template_name} (v{detailTarget.version})</h2>
                <p className="text-xs text-ink-500">{detailTarget.template_code} · {detailTarget.scope} · {detailTarget.document_type}</p>
              </div>
              <button type="button" onClick={() => setDetailTarget(null)} className="p-1 rounded hover:bg-gray-200"><X className="w-5 h-5" /></button>
            </div>
            <div className="flex gap-2 px-5 pt-3 border-b border-line text-xs font-semibold">
              {[['rules', 'Mapping Rules'], ['versions', 'Version History'], ['usage', 'Usage History']].map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setDetailTab(k)}
                  className={clsx('px-3 py-2 border-b-2', detailTab === k ? 'border-brand-600 text-brand-600' : 'border-transparent text-ink-500')}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="p-5 overflow-y-auto text-xs space-y-3">
              {detailTab === 'rules' ? (
                <>
                  <p className="text-ink-500">{detailTarget.description || 'No description.'}</p>
                  <div className="space-y-2">
                    {(detailTarget.mapping_rules || []).map((r, i) => (
                      <div key={i} className="p-3 rounded border border-line bg-surface-muted">
                        <div className="font-semibold text-ink-900">
                          {r.source_column} → <span className="font-mono text-brand-700">{r.kpi_code || 'Unassigned'}</span> ({r.unit || 'no unit'})
                        </div>
                        {r.aliases?.length ? <div className="text-ink-500 mt-0.5">Aliases: {r.aliases.join(', ')}</div> : null}
                        {r.extraction_rule ? <div className="text-ink-500 mt-0.5">Rule: {r.extraction_rule}</div> : null}
                      </div>
                    ))}
                  </div>
                </>
              ) : detailTab === 'versions' ? (
                <div className="space-y-2">
                  {(detailTarget.version_history || []).slice().reverse().map((v) => (
                    <div key={v.version} className="p-3 rounded border border-line bg-surface-muted">
                      <div className="font-semibold">v{v.version} — {v.change_summary}</div>
                      <div className="text-ink-500 mt-0.5">{formatDateTime(v.created_at)} · {(v.mapping_rules || []).length} rule(s)</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  {(usageRes?.data || []).length === 0 ? (
                    <p className="text-ink-500">No usage history recorded yet.</p>
                  ) : (
                    (usageRes?.data || []).map((u) => (
                      <div key={u._id} className="p-3 rounded border border-line bg-surface-muted">
                        <div className="font-semibold">v{u.template_version} · Batch {u.batch_id?.batch_code || '—'} · Mapped: {u.mapped_count}</div>
                        <div className="text-ink-500 mt-0.5">{formatDateTime(u.used_at)} · By {u.user_id?.display_name || 'User'}</div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <LocalFilePreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />
    </div>
  );
}
