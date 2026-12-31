import React, { useEffect, useState } from 'react';
import clsx from 'clsx';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileQuestion,
  Loader2,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { evidenceMgmtApi } from '../../api/endpoints.js';
import { formatBytes, formatDateTime, formatNumber } from '../../lib/formatters.js';
import { Button } from '../../components/shared.jsx';

export const EVIDENCE_DOC_TYPES = [
  'Electricity Bill',
  'Water Bill',
  'Fuel Consumption Record',
  'Waste Management Report',
  'Employee Training Record',
  'Health and Safety Report',
  'Compliance Certificate',
  'Financial and Procurement Document',
  'Other Supporting Evidence',
];

export const MAPPING_STATUS_LIST = [
  'Processing',
  'Suggested',
  'Review Required',
  'Confirmed',
  'Unmapped',
  'Duplicate',
  'Failed',
  'Rejected',
];

const MAPPING_BADGE_MAP = {
  Processing: { bg: 'bg-blue-100', text: 'text-blue-700', Icon: Loader2 },
  Suggested: { bg: 'bg-sky-100', text: 'text-sky-800', Icon: Sparkles },
  'Review Required': { bg: 'bg-amber-100', text: 'text-amber-800', Icon: AlertTriangle },
  Confirmed: { bg: 'bg-emerald-100', text: 'text-emerald-800', Icon: CheckCircle2 },
  Unmapped: { bg: 'bg-gray-200', text: 'text-gray-700', Icon: FileQuestion },
  Duplicate: { bg: 'bg-purple-100', text: 'text-purple-800', Icon: Copy },
  Failed: { bg: 'bg-red-100', text: 'text-red-800', Icon: XCircle },
  Rejected: { bg: 'bg-rose-100', text: 'text-rose-800', Icon: XCircle },
  Completed: { bg: 'bg-emerald-100', text: 'text-emerald-800', Icon: CheckCircle2 },
  'Completed with Errors': { bg: 'bg-amber-100', text: 'text-amber-800', Icon: AlertTriangle },
  Pending: { bg: 'bg-gray-200', text: 'text-gray-700', Icon: Clock },
};

export function MappingStatusBadge({ status }) {
  const cfg = MAPPING_BADGE_MAP[status] || MAPPING_BADGE_MAP.Unmapped;
  const Icon = cfg.Icon;
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap',
        cfg.bg,
        cfg.text,
      )}
    >
      <Icon
        className={clsx('w-3.5 h-3.5 shrink-0', status === 'Processing' && 'animate-spin')}
        aria-hidden="true"
      />
      <span>{status}</span>
    </span>
  );
}

export function ConfidenceBadge({ score }) {
  if (score === null || score === undefined) return <span className="text-xs text-ink-500">—</span>;
  const pct = Math.round(score * 100);
  const cls =
    pct >= 75
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : pct >= 45
        ? 'bg-amber-50 text-amber-700 border-amber-200'
        : 'bg-gray-100 text-gray-700 border-gray-200';
  return (
    <span className={clsx('inline-flex items-center px-2 py-0.5 rounded border text-xs font-semibold', cls)}>
      {pct}%
    </span>
  );
}

export async function triggerDocumentDownload(documentId, fileName) {
  const res = await evidenceMgmtApi.downloadDocumentBlob(documentId, false);
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName || 'evidence';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function DocumentPreviewModal({ doc, onClose }) {
  const [blobUrl, setBlobUrl] = useState(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let currentUrl = null;
    if (!doc) return undefined;

    const canInline = doc.mime_type === 'application/pdf' || doc.mime_type?.startsWith('image/');
    if (!canInline) {
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    setErr('');
    evidenceMgmtApi
      .downloadDocumentBlob(doc.document_id || doc.id, true)
      .then((res) => {
        if (!active) return;
        currentUrl = URL.createObjectURL(res.data);
        setBlobUrl(currentUrl);
      })
      .catch(() => {
        if (active) setErr('Could not load preview for this document.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [doc]);

  if (!doc) return null;

  const canInline = doc.mime_type === 'application/pdf' || doc.mime_type?.startsWith('image/');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${doc.file_name}`}
    >
      <div className="bg-surface border border-line rounded-card shadow-card max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line bg-surface-muted">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-ink-900 truncate">{doc.file_name}</h2>
            <p className="text-xs text-ink-500">
              {doc.document_type} · {formatBytes(doc.file_size_bytes)}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              size="sm"
              icon={Download}
              onClick={() => triggerDocumentDownload(doc.document_id || doc.id, doc.file_name)}
            >
              Download
            </Button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-input hover:bg-gray-200"
              aria-label="Close preview"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto bg-gray-100 flex items-center justify-center p-4 min-h-[400px]">
          {loading ? (
            <Loader2 className="w-7 h-7 animate-spin text-brand-600" />
          ) : err ? (
            <p className="text-sm text-red-700">{err}</p>
          ) : canInline && blobUrl ? (
            doc.mime_type === 'application/pdf' ? (
              <iframe src={blobUrl} title={doc.file_name} className="w-full h-[70vh] rounded border border-line bg-white" />
            ) : (
              <img src={blobUrl} alt={doc.file_name} className="max-h-[70vh] max-w-full rounded shadow" />
            )
          ) : (
            <div className="text-center space-y-3 bg-surface p-8 rounded-card border border-line">
              <p className="text-sm text-ink-900 font-medium">
                Inline preview is available for PDF and image files.
              </p>
              <Button
                variant="primary"
                icon={Download}
                onClick={() => triggerDocumentDownload(doc.document_id || doc.id, doc.file_name)}
              >
                Download {doc.file_name}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ExtractedDataModal({ doc, onClose }) {
  if (!doc) return null;
  const ex = doc.extracted_data || {};
  const unavailable = (v) =>
    v === null || v === undefined || v === '' ? (
      <span className="text-ink-500 italic">Unavailable</span>
    ) : (
      v
    );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Extracted data for ${doc.file_name}`}
    >
      <div className="bg-surface border border-line rounded-card shadow-card max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line bg-surface-muted">
          <div>
            <h2 className="text-base font-semibold text-ink-900">Extracted Document Data</h2>
            <p className="text-xs text-ink-500">{doc.file_name}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-input hover:bg-gray-200"
            aria-label="Close extracted data modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-input bg-surface-muted border border-line">
              <div className="text-xs text-ink-500">Document Type</div>
              <div className="font-semibold text-ink-900">{unavailable(doc.document_type)}</div>
            </div>
            <div className="p-3 rounded-input bg-surface-muted border border-line">
              <div className="text-xs text-ink-500">Extraction Method / OCR</div>
              <div className="font-semibold text-ink-900">
                {unavailable(ex.extraction_method)} ({ex.ocr_status || 'not_needed'})
              </div>
            </div>
            <div className="p-3 rounded-input bg-surface-muted border border-line">
              <div className="text-xs text-ink-500">Document Date</div>
              <div className="font-medium text-ink-900">{unavailable(ex.document_date)}</div>
            </div>
            <div className="p-3 rounded-input bg-surface-muted border border-line">
              <div className="text-xs text-ink-500">Reporting Date Range</div>
              <div className="font-medium text-ink-900">{unavailable(ex.reporting_date_range)}</div>
            </div>
            <div className="p-3 rounded-input bg-surface-muted border border-line">
              <div className="text-xs text-ink-500">Department</div>
              <div className="font-medium text-ink-900">{unavailable(ex.department)}</div>
            </div>
            <div className="p-3 rounded-input bg-surface-muted border border-line">
              <div className="text-xs text-ink-500">Organisation / Facility</div>
              <div className="font-medium text-ink-900">{unavailable(ex.organization_or_facility)}</div>
            </div>
            <div className="p-3 rounded-input bg-surface-muted border border-line">
              <div className="text-xs text-ink-500">Invoice / Reference No.</div>
              <div className="font-medium text-ink-900">{unavailable(ex.reference_number)}</div>
            </div>
            <div className="p-3 rounded-input bg-surface-muted border border-line">
              <div className="text-xs text-ink-500">Measurement Value &amp; Unit</div>
              <div className="font-semibold text-ink-900">
                {ex.measurement_value !== null && ex.measurement_value !== undefined
                  ? `${formatNumber(ex.measurement_value)} ${ex.unit || ''}`
                  : unavailable(null)}
              </div>
            </div>
          </div>

          {ex.keywords?.length > 0 ? (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-500 mb-2">Keywords</h3>
              <div className="flex flex-wrap gap-1.5">
                {ex.keywords.map((kw) => (
                  <span
                    key={kw}
                    className="px-2 py-0.5 rounded-full bg-brand-50 text-brand-700 text-xs font-medium"
                  >
                    {kw}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-500 mb-1.5">
              Supporting Text (Untrusted Document Content)
            </h3>
            <pre className="p-3 rounded-input bg-gray-50 border border-line text-xs text-ink-900 whitespace-pre-wrap max-h-48 overflow-y-auto">
              {ex.supporting_text || 'Unavailable — no text could be extracted.'}
            </pre>
          </div>

          {doc.mappings?.length > 0 ? (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-500 mb-2">
                Suggested KPI Mappings ({doc.mappings.length})
              </h3>
              <div className="space-y-2">
                {doc.mappings.map((m) => (
                  <div key={m.id} className="p-3 rounded-input border border-line bg-surface-muted space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-ink-900">
                        {m.kpi ? `${m.kpi.kpi_code} — ${m.kpi.kpi_name}` : 'Unassigned KPI'}
                      </span>
                      <div className="flex items-center gap-2">
                        <ConfidenceBadge score={m.confidence_score} />
                        <MappingStatusBadge status={m.mapping_status} />
                      </div>
                    </div>
                    <p className="text-xs text-ink-500">{m.explanation || 'No explanation provided.'}</p>
                    <p className="text-[11px] text-ink-500">
                      Method: <span className="font-medium">{m.mapping_method}</span>
                      {m.disclosures?.length
                        ? ` · Disclosures: ${m.disclosures.map((d) => d.disclosure_code).join(', ')}`
                        : ''}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="text-[11px] text-ink-500 pt-2 border-t border-line">
            Uploaded {formatDateTime(doc.created_at)} · SHA-256: <span className="font-mono break-all">{doc.file_hash}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Preview a local File object (before uploading) — supports PDF, images, and CSV/text */
export function LocalFilePreviewModal({ file, onClose }) {
  const [url, setUrl] = useState(null);
  const [textContent, setTextContent] = useState(null);

  useEffect(() => {
    if (!file) return undefined;
    const isPdfOrImg = file.type === 'application/pdf' || file.type?.startsWith('image/');
    const isTextOrCsv =
      file.type === 'text/csv' ||
      file.type?.startsWith('text/') ||
      /\.(csv|txt|json)$/i.test(file.name || '');

    if (isPdfOrImg) {
      const objUrl = URL.createObjectURL(file);
      setUrl(objUrl);
      setTextContent(null);
      return () => URL.revokeObjectURL(objUrl);
    }
    if (isTextOrCsv) {
      const reader = new FileReader();
      reader.onload = () => setTextContent(String(reader.result || '').slice(0, 12000));
      reader.readAsText(file);
      setUrl(null);
      return undefined;
    }
    setUrl(null);
    setTextContent(null);
    return undefined;
  }, [file]);

  if (!file) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${file.name}`}
    >
      <div className="bg-surface border border-line rounded-card shadow-card max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line bg-surface-muted">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-ink-900 truncate">{file.name}</h2>
            <p className="text-xs text-ink-500">
              {file.type || 'Unknown type'} · {formatBytes(file.size)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-input hover:bg-gray-200"
            aria-label="Close local preview"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 overflow-auto p-4 bg-gray-50 min-h-[300px]">
          {url && file.type === 'application/pdf' ? (
            <iframe src={url} title={file.name} className="w-full h-[65vh] rounded border border-line bg-white" />
          ) : url ? (
            <img src={url} alt={file.name} className="max-h-[65vh] mx-auto rounded shadow" />
          ) : textContent !== null ? (
            <pre className="p-3 rounded border border-line bg-white text-xs text-ink-900 whitespace-pre-wrap overflow-x-auto">
              {textContent || '(Empty file)'}
            </pre>
          ) : (
            <div className="text-center py-12 text-sm text-ink-500">
              Inline preview is supported for PDF, PNG, JPG, and CSV files.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
