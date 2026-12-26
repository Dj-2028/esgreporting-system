import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { evidenceMgmtApi } from '../../api/endpoints.js';
import { ROLES } from '../../lib/constants.js';
import { getFriendlyErrorMessage } from '../../lib/errors.js';
import { formatDateTime } from '../../lib/formatters.js';
import { useAuthStore } from '../../store/authStore.js';
import { Button, EmptyState, ErrorState, Skeleton } from '../../components/shared.jsx';
import { MappingStatusBadge } from './evidenceShared.jsx';

export function UploadHistoryPage() {
  const userRoles = useAuthStore((s) => s.user?.roles || []);
  const canRetry = userRoles.includes(ROLES.ADMIN) || userRoles.includes(ROLES.DATA_OWNER);
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);

  const { data: res, isLoading, error, refetch } = useQuery({
    queryKey: ['evidence-batches', { page }],
    queryFn: () => evidenceMgmtApi.listBatches({ page, limit: 20 }),
  });
  const rows = res?.data || [];
  const meta = res?.meta || { page: 1, total_pages: 1, total: 0 };

  const retryMutation = useMutation({
    mutationFn: (batchId) => evidenceMgmtApi.retryBatchFailures(batchId),
    onSuccess: (out) => {
      toast.success(`Retried ${out.retried_count} failed document(s)`);
      queryClient.invalidateQueries({ queryKey: ['evidence-batches'] });
      queryClient.invalidateQueries({ queryKey: ['evidence-mappings'] });
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink-900 tracking-tight">Upload History</h1>
          <p className="text-sm text-ink-500 mt-1">
            Audit bulk evidence batches, processing counts, duplicates, and failed items.
          </p>
        </div>
        {canRetry ? (
          <Link
            to="/evidence/bulk-upload"
            className="inline-flex items-center justify-center px-4 py-2 text-sm font-medium rounded-input bg-brand-600 text-white hover:bg-brand-700"
          >
            New Bulk Upload
          </Link>
        ) : null}
      </div>

      {isLoading ? (
        <Skeleton rows={5} />
      ) : error ? (
        <ErrorState message={getFriendlyErrorMessage(error)} onRetry={() => refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No bulk upload batches yet"
          description="Create your first upload batch from Bulk Upload."
        />
      ) : (
        <div className="bg-surface border border-line rounded-card shadow-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-line text-sm">
              <thead className="bg-surface-muted">
                <tr>
                  {[
                    'Batch ID',
                    'Period',
                    'Department',
                    'Uploaded By',
                    'Uploaded At',
                    'Total',
                    'Processed',
                    'Confirmed',
                    'Duplicate',
                    'Failed',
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
                {rows.map((b) => (
                  <tr key={b.id} className="hover:bg-surface-muted/60">
                    <td className="px-3 py-3 font-mono text-xs font-semibold text-ink-900 whitespace-nowrap">
                      {b.batch_code}
                    </td>
                    <td className="px-3 py-3 text-xs whitespace-nowrap">{b.period?.period_name || '—'}</td>
                    <td className="px-3 py-3 text-xs text-ink-500 whitespace-nowrap">{b.department?.department_name || '—'}</td>
                    <td className="px-3 py-3 text-xs text-ink-500 whitespace-nowrap">{b.uploaded_by?.display_name || '—'}</td>
                    <td className="px-3 py-3 text-xs text-ink-500 whitespace-nowrap">{formatDateTime(b.created_at)}</td>
                    <td className="px-3 py-3 text-xs font-semibold">{b.total_files}</td>
                    <td className="px-3 py-3 text-xs">{b.processed_files}</td>
                    <td className="px-3 py-3 text-xs text-emerald-700 font-medium">{b.confirmed_files}</td>
                    <td className="px-3 py-3 text-xs text-purple-700">{b.duplicate_files}</td>
                    <td className="px-3 py-3 text-xs text-red-700 font-medium">{b.failed_files}</td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <MappingStatusBadge status={b.status} />
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <Link
                          to={`/evidence/mapping-review?batch=${b.id}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
                        >
                          <span>Review</span>
                          <ExternalLink className="w-3 h-3" />
                        </Link>
                        {canRetry && b.failed_files > 0 ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            icon={RefreshCw}
                            loading={retryMutation.isPending && retryMutation.variables === b.id}
                            onClick={() => retryMutation.mutate(b.id)}
                          >
                            Retry
                          </Button>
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
    </div>
  );
}
