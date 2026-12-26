import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, Eye } from 'lucide-react';
import { cycleApi, evidenceMgmtApi, masterApi } from '../../api/endpoints.js';
import { getFriendlyErrorMessage } from '../../lib/errors.js';
import { formatBytes, formatDateTime } from '../../lib/formatters.js';
import { Button, EmptyState, ErrorState, Skeleton } from '../../components/shared.jsx';
import {
  DocumentPreviewModal,
  EVIDENCE_DOC_TYPES,
  MAPPING_STATUS_LIST,
  MappingStatusBadge,
  triggerDocumentDownload,
} from './evidenceShared.jsx';

export function EvidenceRepositoryPage() {
  const [q, setQ] = useState('');
  const [periodId, setPeriodId] = useState('');
  const [deptId, setDeptId] = useState('');
  const [docType, setDocType] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [previewDoc, setPreviewDoc] = useState(null);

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

  const params = {
    page,
    limit: 20,
    ...(q.trim() ? { q: q.trim() } : {}),
    ...(periodId ? { reporting_period_id: periodId } : {}),
    ...(deptId ? { department_id: deptId } : {}),
    ...(docType ? { document_type: docType } : {}),
    ...(statusFilter ? { mapping_status: statusFilter } : {}),
  };

  const { data: res, isLoading, error, refetch } = useQuery({
    queryKey: ['evidence-repository', params],
    queryFn: () => evidenceMgmtApi.listRepository(params),
  });
  const rows = res?.data || [];
  const meta = res?.meta || { page: 1, total_pages: 1, total: 0 };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-ink-900 tracking-tight">Evidence Repository</h1>
        <p className="text-sm text-ink-500 mt-1">
          Centralised archive of uploaded evidence documents linked to KPI records without duplicating stored files.
        </p>
      </div>

      <div className="bg-surface border border-line rounded-card p-4 shadow-card grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <input
          type="search"
          placeholder="Search file name…"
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

      {isLoading ? (
        <Skeleton rows={6} />
      ) : error ? (
        <ErrorState message={getFriendlyErrorMessage(error)} onRetry={() => refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="Repository is empty"
          description="Uploaded and authorised evidence documents will appear here."
        />
      ) : (
        <div className="bg-surface border border-line rounded-card shadow-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-line text-sm">
              <thead className="bg-surface-muted">
                <tr>
                  {[
                    'File Name',
                    'Document Type',
                    'Upload Date',
                    'Uploaded By',
                    'Size',
                    'Department',
                    'Period',
                    'Linked KPI Records',
                    'Status',
                    'Actions',
                  ].map((h) => (
                    <th key={h} className="px-3 py-3 text-left text-xs font-semibold uppercase tracking-wider text-ink-500 whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line bg-surface">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-surface-muted/60">
                    <td className="px-3 py-3 font-medium text-ink-900 max-w-[220px] truncate" title={row.file_name}>
                      {row.file_name}
                    </td>
                    <td className="px-3 py-3 text-xs whitespace-nowrap">{row.document_type}</td>
                    <td className="px-3 py-3 text-xs text-ink-500 whitespace-nowrap">{formatDateTime(row.created_at)}</td>
                    <td className="px-3 py-3 text-xs text-ink-500 whitespace-nowrap">{row.uploaded_by?.display_name || '—'}</td>
                    <td className="px-3 py-3 text-xs text-ink-500 whitespace-nowrap">{formatBytes(row.file_size_bytes)}</td>
                    <td className="px-3 py-3 text-xs text-ink-500 whitespace-nowrap">{row.department?.department_name || '—'}</td>
                    <td className="px-3 py-3 text-xs text-ink-500 whitespace-nowrap">{row.period?.period_name || '—'}</td>
                    <td className="px-3 py-3 text-xs">
                      {row.linked_records?.length ? (
                        <div className="flex flex-wrap gap-1">
                          {row.linked_records.map((lr) => (
                            <Link
                              key={lr.mapping_id}
                              to={`/records/${lr.kpi_record_id}`}
                              className="px-2 py-0.5 rounded bg-brand-50 text-brand-700 font-semibold hover:underline"
                            >
                              {lr.kpi_code}
                            </Link>
                          ))}
                        </div>
                      ) : (
                        <span className="text-ink-500">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <MappingStatusBadge status={row.mapping_status} />
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(row)}
                          title="Preview"
                          className="p-1.5 rounded hover:bg-gray-100 text-ink-900"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerDocumentDownload(row.id, row.file_name)}
                          title="Download"
                          className="p-1.5 rounded hover:bg-gray-100 text-ink-900"
                        >
                          <Download className="w-4 h-4" />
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
    </div>
  );
}
