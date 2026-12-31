import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Check,
  CheckCheck,
  Eye,
  FileSearch,
  Pencil,
  RefreshCw,
  Save,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { cycleApi, evidenceMgmtApi, masterApi } from '../../api/endpoints.js';
import { ROLES } from '../../lib/constants.js';
import { getFriendlyErrorMessage } from '../../lib/errors.js';
import { formatNumber } from '../../lib/formatters.js';
import { useAuthStore } from '../../store/authStore.js';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Skeleton,
} from '../../components/shared.jsx';
import {
  ConfidenceBadge,
  DocumentPreviewModal,
  EVIDENCE_DOC_TYPES,
  ExtractedDataModal,
  MAPPING_STATUS_LIST,
  MappingStatusBadge,
} from './evidenceShared.jsx';

export function MappingReviewPage() {
  const userRoles = useAuthStore((s) => s.user?.roles || []);
  const canEdit = userRoles.includes(ROLES.ADMIN) || userRoles.includes(ROLES.DATA_OWNER);
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const [batchId, setBatchId] = useState(searchParams.get('batch') || '');
  const [periodId, setPeriodId] = useState('');
  const [deptId, setDeptId] = useState('');
  const [docType, setDocType] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState([]);

  const [previewDoc, setPreviewDoc] = useState(null);
  const [extractedDoc, setExtractedDoc] = useState(null);
  const [editTarget, setEditTarget] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);

  const [editKpiRecordId, setEditKpiRecordId] = useState('');
  const [editPeriodId, setEditPeriodId] = useState('');
  const [editValue, setEditValue] = useState('');
  const [editUnit, setEditUnit] = useState('');
  const [editRemarks, setEditRemarks] = useState('');
  const [bulkRecordId, setBulkRecordId] = useState('');
  const [saveTplTarget, setSaveTplTarget] = useState(null);
  const [saveTplName, setSaveTplName] = useState('');
  const [saveTplCol, setSaveTplCol] = useState('');

  const saveTplMutation = useMutation({
    mutationFn: () =>
      evidenceMgmtApi.saveFromMapping({
        mapping_id: saveTplTarget.id,
        mode: 'new',
        template_name: saveTplName,
        source_column: saveTplCol || saveTplTarget.kpi?.kpi_name || 'Measurement',
      }),
    onSuccess: (tpl) => {
      toast.success(`Saved reusable template "${tpl.template_name}"`);
      setSaveTplTarget(null);
      setSaveTplName('');
      setSaveTplCol('');
      queryClient.invalidateQueries({ queryKey: ['mapping-templates'] });
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const { data: periodsRes } = useQuery({
    queryKey: ['periods'],
    queryFn: () => cycleApi.listPeriods({ limit: 50 }),
  });
  const periods = periodsRes?.data || [];

  const { data: deptsRes } = useQuery({
    queryKey: ['departments', 'all'],
    queryFn: () => masterApi.listDepartments({ limit: 100 }),
  });
  const departments = deptsRes?.data || [];

  const { data: analytics } = useQuery({
    queryKey: ['evidence-analytics', { periodId, deptId, docType, statusFilter }],
    queryFn: () =>
      evidenceMgmtApi.getAnalytics({
        ...(periodId ? { reporting_period_id: periodId } : {}),
        ...(deptId ? { department_id: deptId } : {}),
        ...(docType ? { document_type: docType } : {}),
        ...(statusFilter ? { mapping_status: statusFilter } : {}),
      }),
  });

  const queryParams = {
    page,
    limit: 20,
    ...(batchId ? { batch_id: batchId } : {}),
    ...(periodId ? { reporting_period_id: periodId } : {}),
    ...(deptId ? { department_id: deptId } : {}),
    ...(docType ? { document_type: docType } : {}),
    ...(statusFilter ? { mapping_status: statusFilter } : {}),
    ...(q.trim() ? { q: q.trim() } : {}),
  };

  const { data: listRes, isLoading, error, refetch } = useQuery({
    queryKey: ['evidence-mappings', queryParams],
    queryFn: () => evidenceMgmtApi.listMappings(queryParams),
  });

  const rows = listRes?.data || [];
  const meta = listRes?.meta || { page: 1, total_pages: 1, total: 0 };

  const activePeriodForRecords = editPeriodId || periodId || periods.find((p) => p.period_status === 'In Progress')?._id || '';
  const { data: recordsRes } = useQuery({
    queryKey: ['records-for-mapping', activePeriodForRecords],
    queryFn: () => cycleApi.listRecords({ reporting_period_id: activePeriodForRecords, limit: 100 }),
    enabled: Boolean(activePeriodForRecords && (editTarget || bulkAssignOpen)),
  });
  const kpiRecords = recordsRes?.data || [];

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['evidence-mappings'] });
    queryClient.invalidateQueries({ queryKey: ['evidence-analytics'] });
    queryClient.invalidateQueries({ queryKey: ['evidence-repository'] });
    queryClient.invalidateQueries({ queryKey: ['evidence-batches'] });
  };

  const confirmMutation = useMutation({
    mutationFn: (mappingId) => evidenceMgmtApi.confirmMapping(mappingId),
    onSuccess: () => {
      toast.success('Mapping confirmed and evidence attached to KPI record');
      invalidate();
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const bulkConfirmMutation = useMutation({
    mutationFn: (mappingIds) => evidenceMgmtApi.bulkConfirm(mappingIds),
    onSuccess: (res) => {
      toast.success(`Confirmed ${res.confirmed.length} mapping(s)${res.failed.length ? `, ${res.failed.length} failed` : ''}`);
      setSelectedIds([]);
      invalidate();
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, reason }) => evidenceMgmtApi.rejectMapping(id, reason),
    onSuccess: () => {
      toast.success('Mapping rejected');
      setRejectTarget(null);
      invalidate();
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const retryMutation = useMutation({
    mutationFn: (docId) => evidenceMgmtApi.retryDocument(docId),
    onSuccess: () => {
      toast.success('Reprocessing queued');
      invalidate();
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const removeMutation = useMutation({
    mutationFn: (docId) => evidenceMgmtApi.removeDocument(docId),
    onSuccess: () => {
      toast.success('Document removed');
      invalidate();
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const bulkRemoveMutation = useMutation({
    mutationFn: (docIds) => evidenceMgmtApi.bulkRemoveDocuments(docIds),
    onSuccess: (res) => {
      toast.success(`Removed ${res.removed.length} document(s)${res.failed.length ? `, ${res.failed.length} skipped` : ''}`);
      setSelectedIds([]);
      invalidate();
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const editMutation = useMutation({
    mutationFn: () =>
      evidenceMgmtApi.updateMapping(editTarget.id, {
        ...(editKpiRecordId ? { kpi_record_id: editKpiRecordId } : {}),
        ...(editPeriodId ? { reporting_period_id: editPeriodId } : {}),
        extracted_value: editValue === '' ? null : Number(editValue),
        extracted_unit: editUnit || null,
        remarks: editRemarks,
      }),
    onSuccess: () => {
      toast.success('Mapping updated');
      setEditTarget(null);
      invalidate();
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const bulkAssignMutation = useMutation({
    mutationFn: () =>
      evidenceMgmtApi.manualAssign({
        document_ids: selectedIds,
        kpi_record_id: bulkRecordId,
      }),
    onSuccess: (res) => {
      toast.success(`Assigned ${res.assigned_count} document(s)`);
      setBulkAssignOpen(false);
      setBulkRecordId('');
      setSelectedIds([]);
      invalidate();
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const openEditModal = (row) => {
    const m = row.primary_mapping;
    setEditTarget(m || null);
    if (m) {
      setEditKpiRecordId(m.kpi_record_id || '');
      setEditPeriodId(m.reporting_period_id || row.period?.id || '');
      setEditValue(m.extracted_value ?? '');
      setEditUnit(m.extracted_unit || row.extracted_data?.unit || '');
      setEditRemarks(m.remarks || '');
    } else {
      setSelectedIds([row.id]);
      setBulkAssignOpen(true);
    }
  };

  const toggleAll = (checked) => {
    setSelectedIds(checked ? rows.map((r) => r.id) : []);
  };
  const toggleOne = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectedMappingIds = rows
    .filter((r) => selectedIds.includes(r.id) && r.primary_mapping && r.primary_mapping.mapping_status !== 'Confirmed')
    .map((r) => r.primary_mapping.id);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-ink-900 tracking-tight">Mapping Review</h1>
        <p className="text-sm text-ink-500 mt-1">
          Inspect extracted evidence data, verify suggested KPI mappings, and attach confirmed evidence to KPI records.
        </p>
      </div>

      {/* Analytics cards */}
      {analytics ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Total Documents', value: analytics.total_documents, tone: 'text-ink-900' },
              { label: 'Successfully Mapped', value: analytics.successfully_mapped, tone: 'text-sky-700' },
              { label: 'Pending Review', value: analytics.pending_review, tone: 'text-amber-700' },
              { label: 'Unmapped', value: analytics.unmapped_documents, tone: 'text-gray-700' },
              { label: 'Failed Processing', value: analytics.failed_processing, tone: 'text-red-700' },
              { label: 'Confirmed', value: analytics.confirmed_mappings, tone: 'text-emerald-700' },
            ].map((card) => (
              <div key={card.label} className="bg-surface border border-line rounded-card p-3.5 shadow-card">
                <div className="text-xs text-ink-500">{card.label}</div>
                <div className={`text-2xl font-bold mt-1 ${card.tone}`}>{card.value}</div>
              </div>
            ))}
          </div>

          {analytics.coverage_by_pillar?.length > 0 ? (
            <div className="bg-surface border border-line rounded-card p-4 shadow-card">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-500 mb-3">
                Evidence Coverage by ESG Pillar
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {analytics.coverage_by_pillar.map((p) => (
                  <div key={p.pillar_code} className="space-y-1">
                    <div className="flex justify-between text-xs font-medium">
                      <span className="text-ink-900">
                        {p.pillar_code} · {p.pillar_name}
                      </span>
                      <span className="text-ink-500">
                        {p.covered_kpis}/{p.total_kpis} ({p.coverage_pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-gray-200 overflow-hidden">
                      <div className="h-full bg-brand-600 transition-all" style={{ width: `${p.coverage_pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Filters */}
      <div className="bg-surface border border-line rounded-card p-4 shadow-card grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <input
          type="search"
          placeholder="Search file name or ref…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          className="border border-line rounded-input px-3 py-2 text-sm"
        />
        <select
          value={periodId}
          onChange={(e) => {
            setPeriodId(e.target.value);
            setPage(1);
          }}
          className="border border-line rounded-input px-3 py-2 text-sm bg-surface"
        >
          <option value="">All periods</option>
          {periods.map((p) => (
            <option key={p._id} value={p._id}>
              {p.period_name}
            </option>
          ))}
        </select>
        <select
          value={deptId}
          onChange={(e) => {
            setDeptId(e.target.value);
            setPage(1);
          }}
          className="border border-line rounded-input px-3 py-2 text-sm bg-surface"
        >
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d._id} value={d._id}>
              {d.department_name}
            </option>
          ))}
        </select>
        <select
          value={docType}
          onChange={(e) => {
            setDocType(e.target.value);
            setPage(1);
          }}
          className="border border-line rounded-input px-3 py-2 text-sm bg-surface"
        >
          <option value="">All document types</option>
          {EVIDENCE_DOC_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="border border-line rounded-input px-3 py-2 text-sm bg-surface"
        >
          <option value="">All statuses</option>
          {MAPPING_STATUS_LIST.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {batchId ? (
        <div className="flex items-center justify-between px-3 py-2 rounded-input bg-brand-50 text-brand-700 text-xs font-medium">
          <span>Filtered to batch ID: {batchId}</span>
          <button type="button" onClick={() => setBatchId('')} className="hover:underline">
            Clear batch filter
          </button>
        </div>
      ) : null}

      {/* Bulk actions bar */}
      {canEdit && selectedIds.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-card bg-brand-50 border border-brand-200">
          <span className="text-sm font-semibold text-brand-700">{selectedIds.length} document(s) selected</span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              icon={CheckCheck}
              disabled={selectedMappingIds.length === 0}
              loading={bulkConfirmMutation.isPending}
              onClick={() => bulkConfirmMutation.mutate(selectedMappingIds)}
            >
              Confirm Validated ({selectedMappingIds.length})
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setBulkAssignOpen(true)}>
              Assign to KPI
            </Button>
            <Button
              variant="danger"
              size="sm"
              icon={Trash2}
              loading={bulkRemoveMutation.isPending}
              onClick={() => bulkRemoveMutation.mutate(selectedIds)}
            >
              Remove Selected
            </Button>
          </div>
        </div>
      ) : null}

      {/* Review table */}
      {isLoading ? (
        <Skeleton rows={6} />
      ) : error ? (
        <ErrorState message={getFriendlyErrorMessage(error)} onRetry={() => refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No evidence documents found"
          description="Upload documents via Bulk Upload or adjust your filters."
        />
      ) : (
        <div className="bg-surface border border-line rounded-card shadow-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-line text-sm">
              <thead className="bg-surface-muted">
                <tr>
                  <th className="px-3 py-3 text-left">
                    <input
                      type="checkbox"
                      aria-label="Select all documents"
                      checked={rows.length > 0 && selectedIds.length === rows.length}
                      onChange={(e) => toggleAll(e.target.checked)}
                    />
                  </th>
                  {[
                    'File Name',
                    'Document Type',
                    'Department',
                    'Suggested KPI',
                    'Extracted Value',
                    'Unit',
                    'Reporting Period',
                    'Confidence',
                    'Status',
                    'Actions',
                  ].map((h) => (
                    <th
                      key={h}
                      className="px-3 py-3 text-left text-xs font-semibold uppercase tracking-wider text-ink-500 whitespace-nowrap"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line bg-surface">
                {rows.map((row) => {
                  const pm = row.primary_mapping;
                  return (
                    <tr key={row.id} className="hover:bg-surface-muted/60">
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${row.file_name}`}
                          checked={selectedIds.includes(row.id)}
                          onChange={() => toggleOne(row.id)}
                        />
                      </td>
                      <td className="px-3 py-3 font-medium text-ink-900 max-w-[200px] truncate" title={row.file_name}>
                        {row.file_name}
                      </td>
                      <td className="px-3 py-3 text-xs text-ink-900 whitespace-nowrap">{row.document_type}</td>
                      <td className="px-3 py-3 text-xs text-ink-500 whitespace-nowrap">
                        {row.department?.department_name || row.extracted_data?.department || '—'}
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {pm?.kpi ? (
                          <div>
                            <div className="font-semibold text-ink-900">{pm.kpi.kpi_code}</div>
                            <div className="text-ink-500 truncate max-w-[160px]">{pm.kpi.kpi_name}</div>
                          </div>
                        ) : (
                          <span className="text-ink-500 italic">Unassigned</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-xs font-medium whitespace-nowrap">
                        {pm?.extracted_value !== null && pm?.extracted_value !== undefined
                          ? formatNumber(pm.extracted_value)
                          : row.extracted_data?.measurement_value !== null &&
                              row.extracted_data?.measurement_value !== undefined
                            ? formatNumber(row.extracted_data.measurement_value)
                            : '—'}
                      </td>
                      <td className="px-3 py-3 text-xs text-ink-500 whitespace-nowrap">
                        {pm?.extracted_unit || row.extracted_data?.unit || '—'}
                      </td>
                      <td className="px-3 py-3 text-xs text-ink-500 whitespace-nowrap">
                        {pm?.period?.period_name || row.period?.period_name || '—'}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <ConfidenceBadge score={pm?.confidence_score} />
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <MappingStatusBadge status={row.mapping_status} />
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(row)}
                            title="Preview document"
                            className="p-1.5 rounded hover:bg-gray-100 text-ink-900"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setExtractedDoc(row)}
                            title="View extracted data"
                            className="p-1.5 rounded hover:bg-gray-100 text-ink-900"
                          >
                            <FileSearch className="w-4 h-4" />
                          </button>
                          {canEdit && row.mapping_status !== 'Confirmed' ? (
                            <button
                              type="button"
                              onClick={() => openEditModal(row)}
                              title="Edit KPI mapping"
                              className="p-1.5 rounded hover:bg-gray-100 text-ink-900"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                          ) : null}
                          {canEdit && pm && pm.mapping_status !== 'Confirmed' && pm.kpi_record_id ? (
                            <button
                              type="button"
                              onClick={() => confirmMutation.mutate(pm.id)}
                              title="Confirm mapping"
                              className="p-1.5 rounded hover:bg-emerald-50 text-emerald-700"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                          ) : null}
                          {canEdit && pm && pm.mapping_status !== 'Confirmed' && pm.mapping_status !== 'Rejected' ? (
                            <button
                              type="button"
                              onClick={() => setRejectTarget(pm)}
                              title="Reject mapping"
                              className="p-1.5 rounded hover:bg-red-50 text-red-700"
                            >
                              <XCircle className="w-4 h-4" />
                            </button>
                          ) : null}
                          {canEdit && pm && pm.kpi_record_id ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSaveTplTarget(pm);
                                setSaveTplName(`${row.document_type} → ${pm.kpi?.kpi_code || 'KPI'}`);
                                setSaveTplCol(row.extracted_data?.unit || pm.kpi?.kpi_name || '');
                              }}
                              title="Save as Template"
                              className="p-1.5 rounded hover:bg-blue-50 text-blue-700"
                            >
                              <Save className="w-4 h-4" />
                            </button>
                          ) : null}
                          {canEdit && row.mapping_status === 'Failed' ? (
                            <button
                              type="button"
                              onClick={() => retryMutation.mutate(row.id)}
                              title="Retry processing"
                              className="p-1.5 rounded hover:bg-amber-50 text-amber-700"
                            >
                              <RefreshCw className="w-4 h-4" />
                            </button>
                          ) : null}
                          {canEdit && row.mapping_status !== 'Confirmed' ? (
                            <button
                              type="button"
                              onClick={() => removeMutation.mutate(row.id)}
                              title="Remove document"
                              className="p-1.5 rounded hover:bg-red-50 text-red-700"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {meta.total_pages > 1 ? (
            <div className="flex items-center justify-between px-4 py-3 border-t border-line bg-surface-muted text-xs text-ink-500">
              <span>
                Page {meta.page} of {meta.total_pages} ({meta.total} total)
              </span>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Prev
                </Button>
                <Button variant="secondary" size="sm" disabled={page >= meta.total_pages} onClick={() => setPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
      <ExtractedDataModal doc={extractedDoc} onClose={() => setExtractedDoc(null)} />

      {/* Edit mapping modal */}
      {editTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <div className="bg-surface border border-line rounded-card shadow-card max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-ink-900">Edit KPI Mapping</h2>
              <button type="button" onClick={() => setEditTarget(null)} className="p-1 rounded hover:bg-gray-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-medium text-ink-900 mb-1">Reporting Period</label>
                <select
                  value={editPeriodId}
                  onChange={(e) => setEditPeriodId(e.target.value)}
                  className="w-full border border-line rounded-input px-3 py-2 text-sm bg-surface"
                >
                  {periods.map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.period_name} ({p.period_status})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-900 mb-1">KPI Record</label>
                <select
                  value={editKpiRecordId}
                  onChange={(e) => setEditKpiRecordId(e.target.value)}
                  className="w-full border border-line rounded-input px-3 py-2 text-sm bg-surface"
                >
                  <option value="">Select KPI record…</option>
                  {kpiRecords.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.kpi.kpi_code} — {r.kpi.kpi_name} ({r.kpi.unit_of_measurement})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink-900 mb-1">Extracted Value</label>
                  <input
                    type="number"
                    step="any"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    className="w-full border border-line rounded-input px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-900 mb-1">Unit</label>
                  <input
                    type="text"
                    value={editUnit}
                    onChange={(e) => setEditUnit(e.target.value)}
                    className="w-full border border-line rounded-input px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-900 mb-1">Remarks</label>
                <textarea
                  rows={2}
                  value={editRemarks}
                  onChange={(e) => setEditRemarks(e.target.value)}
                  className="w-full border border-line rounded-input px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditTarget(null)}>Cancel</Button>
              <Button variant="primary" loading={editMutation.isPending} onClick={() => editMutation.mutate()}>
                Save Mapping
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Bulk assign KPI modal */}
      {bulkAssignOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <div className="bg-surface border border-line rounded-card shadow-card max-w-md w-full p-5 space-y-4">
            <h2 className="text-base font-semibold text-ink-900">
              Assign {selectedIds.length} Document(s) to KPI Record
            </h2>
            <select
              value={bulkRecordId}
              onChange={(e) => setBulkRecordId(e.target.value)}
              className="w-full border border-line rounded-input px-3 py-2 text-sm bg-surface"
            >
              <option value="">Select target KPI record…</option>
              {kpiRecords.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.kpi.kpi_code} — {r.kpi.kpi_name} ({r.kpi.unit_of_measurement})
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setBulkAssignOpen(false)}>Cancel</Button>
              <Button
                variant="primary"
                disabled={!bulkRecordId}
                loading={bulkAssignMutation.isPending}
                onClick={() => bulkAssignMutation.mutate()}
              >
                Assign Documents
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        onConfirm={(reason) => rejectMutation.mutate({ id: rejectTarget.id, reason })}
        title="Reject Suggested Mapping"
        message="Provide a brief reason for rejecting this KPI mapping suggestion."
        confirmLabel="Reject Mapping"
        variant="danger"
        requireReason
        loading={rejectMutation.isPending}
      />

      {saveTplTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <div className="bg-surface border border-line rounded-card shadow-card max-w-md w-full p-5 space-y-4 text-sm">
            <h2 className="text-base font-semibold text-ink-900">Save as Reusable Template</h2>
            <p className="text-xs text-ink-500">
              Saves the mapping rule structure for <strong>{saveTplTarget.kpi?.kpi_code}</strong> without storing the extracted KPI value.
            </p>
            <input
              placeholder="Template name"
              value={saveTplName}
              onChange={(e) => setSaveTplName(e.target.value)}
              className="w-full border border-line rounded-input px-3 py-2"
            />
            <input
              placeholder="Source column / extraction key"
              value={saveTplCol}
              onChange={(e) => setSaveTplCol(e.target.value)}
              className="w-full border border-line rounded-input px-3 py-2"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setSaveTplTarget(null)}>Cancel</Button>
              <Button
                variant="primary"
                disabled={!saveTplName.trim()}
                loading={saveTplMutation.isPending}
                onClick={() => saveTplMutation.mutate()}
              >
                Save as Template
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
