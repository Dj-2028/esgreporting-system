import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useDropzone } from 'react-dropzone';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  Sparkles,
  Trash2,
  UploadCloud,
  AlertTriangle,
} from 'lucide-react';
import clsx from 'clsx';
import { cycleApi, evidenceMgmtApi, masterApi } from '../../api/endpoints.js';
import { getFriendlyErrorMessage } from '../../lib/errors.js';
import { formatBytes } from '../../lib/formatters.js';
import { Button } from '../../components/shared.jsx';
import { LocalFilePreviewModal, MappingStatusBadge } from './evidenceShared.jsx';

const ALLOWED_ACCEPT = {
  'application/pdf': ['.pdf'],
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'text/csv': ['.csv'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
};

const MAX_SIZE_BYTES = 10 * 1024 * 1024;

export function BulkUploadPage() {
  const queryClient = useQueryClient();
  const [periodId, setPeriodId] = useState('');
  const [deptId, setDeptId] = useState('');
  const [notes, setNotes] = useState('');
  const [files, setFiles] = useState([]); // { id, file, status, error, progress }
  const [overallPct, setOverallPct] = useState(0);
  const [activeBatchId, setActiveBatchId] = useState(null);
  const [templateFile, setTemplateFile] = useState(null);
  const [templateResult, setTemplateResult] = useState(null);
  const [mappingMode, setMappingMode] = useState('saved'); // 'saved' | 'upload' | 'auto'
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [recommended, setRecommended] = useState([]);
  const [previewLocalFile, setPreviewLocalFile] = useState(null);

  const { data: savedTemplatesRes } = useQuery({
    queryKey: ['mapping-templates', 'active'],
    queryFn: () => evidenceMgmtApi.listTemplates({ status: 'Active', limit: 100 }),
  });
  const savedTemplates = savedTemplatesRes?.data || [];
  const chosenTemplate = savedTemplates.find((t) => t.id === selectedTemplateId) || null;

  const { data: periodsRes } = useQuery({
    queryKey: ['periods'],
    queryFn: () => cycleApi.listPeriods({ limit: 50 }),
  });
  const openPeriods = (periodsRes?.data || []).filter((p) => p.period_status === 'In Progress');

  const { data: deptsRes } = useQuery({
    queryKey: ['departments', 'all'],
    queryFn: () => masterApi.listDepartments({ limit: 100, is_active: true }),
  });
  const departments = deptsRes?.data || [];

  const { data: activeBatch } = useQuery({
    queryKey: ['evidence-batch', activeBatchId],
    queryFn: () => evidenceMgmtApi.getBatch(activeBatchId),
    enabled: Boolean(activeBatchId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === 'Processing' || status === 'Pending' ? 2000 : false;
    },
  });

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: ALLOWED_ACCEPT,
    maxSize: MAX_SIZE_BYTES,
    multiple: true,
    onDropAccepted: (accepted) => {
      const newItems = accepted.map((file) => ({
        id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        status: 'ready',
        error: '',
        progress: 0,
      }));
      setFiles((prev) => [...prev, ...newItems]);
    },
    onDropRejected: (rejections) => {
      const rejectedItems = rejections.map((r) => ({
        id: `rej-${r.file.name}-${Math.random().toString(36).slice(2, 7)}`,
        file: r.file,
        status: 'invalid',
        error:
          r.errors?.[0]?.code === 'file-too-large'
            ? 'Exceeds 10 MB limit'
            : 'Unsupported type (PDF, PNG, JPG, CSV, XLSX, DOCX)',
        progress: 0,
      }));
      setFiles((prev) => [...prev, ...rejectedItems]);
    },
  });

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!periodId) throw new Error('Select a reporting period before uploading.');
      const validFiles = files.filter((f) => f.status === 'ready' || f.status === 'failed');
      if (!validFiles.length) throw new Error('Add at least one valid evidence file.');

      let batchId = activeBatchId;
      if (!batchId) {
        const batch = await evidenceMgmtApi.createBatch({
          reporting_period_id: periodId,
          department_id: deptId || null,
          notes,
        });
        batchId = batch.id;
        setActiveBatchId(batchId);
      }

      setFiles((prev) =>
        prev.map((f) =>
          validFiles.some((vf) => vf.id === f.id) ? { ...f, status: 'uploading', error: '', progress: 5 } : f,
        ),
      );

      const res = await evidenceMgmtApi.uploadBatchFiles(
        batchId,
        validFiles.map((v) => v.file),
        (evt) => {
          if (evt.total) {
            const pct = Math.round((evt.loaded / evt.total) * 100);
            setOverallPct(pct);
            setFiles((prev) =>
              prev.map((f) => (f.status === 'uploading' ? { ...f, progress: pct } : f)),
            );
          }
        },
      );

      const byName = new Map((res.results || []).map((r) => [r.file_name, r]));
      setFiles((prev) =>
        prev.map((f) => {
          const match = byName.get(f.file.name) || [...byName.values()].find((r) => f.file.name.includes(r.file_name));
          if (!match) return f.status === 'uploading' ? { ...f, status: 'queued', progress: 100 } : f;
          if (match.status === 'failed') return { ...f, status: 'failed', error: match.error, progress: 0 };
          if (match.status === 'duplicate') return { ...f, status: 'duplicate', error: 'Exact duplicate (SHA-256)', progress: 100 };
          return { ...f, status: 'queued', progress: 100 };
        }),
      );
      return res;
    },
    onSuccess: (res) => {
      toast.success(`Batch ${res.batch.batch_code} uploaded — processing started`);
      queryClient.invalidateQueries({ queryKey: ['evidence-batch'] });
      queryClient.invalidateQueries({ queryKey: ['evidence-batches'] });
      queryClient.invalidateQueries({ queryKey: ['evidence-mappings'] });
      queryClient.invalidateQueries({ queryKey: ['evidence-analytics'] });
    },
    onError: (err) => {
      toast.error(err.response ? getFriendlyErrorMessage(err) : err.message);
      setFiles((prev) =>
        prev.map((f) => (f.status === 'uploading' ? { ...f, status: 'failed', error: 'Upload failed' } : f)),
      );
    },
  });

  const handleDownloadTemplate = async (format) => {
    try {
      const res = await evidenceMgmtApi.downloadTemplateBlob({
        format,
        ...(activeBatchId ? { batch_id: activeBatchId } : {}),
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `evidence_mapping_template.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err));
    }
  };

  const templateMutation = useMutation({
    mutationFn: () => {
      if (!activeBatchId) throw new Error('Upload your batch files first before applying a mapping template.');
      if (!templateFile) throw new Error('Choose a CSV or XLSX template file.');
      return evidenceMgmtApi.uploadTemplate(activeBatchId, templateFile);
    },
    onSuccess: (res) => {
      setTemplateResult(res);
      toast.success(`Template validated: ${res.valid_count} valid, ${res.error_count} error(s)`);
      queryClient.invalidateQueries({ queryKey: ['evidence-mappings'] });
      queryClient.invalidateQueries({ queryKey: ['evidence-batch', activeBatchId] });
    },
    onError: (err) => {
      toast.error(err.response ? getFriendlyErrorMessage(err) : err.message);
    },
  });

  const applySavedMutation = useMutation({
    mutationFn: (tplId) => {
      if (!activeBatchId) throw new Error('Upload your batch files first before applying a template.');
      return evidenceMgmtApi.applyTemplateToBatch(tplId, { batch_id: activeBatchId });
    },
    onSuccess: (res) => {
      toast.success(`Applied "${res.template_name}" (v${res.template_version}) — ${res.mapped_count} mapping(s) created`);
      queryClient.invalidateQueries({ queryKey: ['evidence-mappings'] });
      queryClient.invalidateQueries({ queryKey: ['evidence-batch', activeBatchId] });
      queryClient.invalidateQueries({ queryKey: ['mapping-templates'] });
    },
    onError: (err) => toast.error(err.response ? getFriendlyErrorMessage(err) : err.message),
  });

  const recommendMutation = useMutation({
    mutationFn: () =>
      evidenceMgmtApi.recommendTemplates({
        file_names: files.map((f) => f.file.name),
        department_id: deptId || null,
        ...(activeBatchId ? { batch_id: activeBatchId } : {}),
      }),
    onSuccess: (list) => {
      setRecommended(list || []);
      if (!list?.length) toast('No matching saved templates found — try uploading or creating one.');
    },
    onError: (err) => toast.error(getFriendlyErrorMessage(err)),
  });

  const retryFailedFiles = () => {
    setFiles((prev) => prev.map((f) => (f.status === 'failed' ? { ...f, status: 'ready', error: '' } : f)));
    uploadMutation.mutate();
  };

  const removeFile = (id) => setFiles((prev) => prev.filter((f) => f.id !== id));
  const startNewBatch = () => {
    setActiveBatchId(null);
    setFiles([]);
    setOverallPct(0);
    setTemplateFile(null);
    setTemplateResult(null);
    setNotes('');
  };

  const readyCount = files.filter((f) => f.status === 'ready').length;
  const failedCount = files.filter((f) => f.status === 'failed').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink-900 tracking-tight">Bulk Evidence Upload</h1>
          <p className="text-sm text-ink-500 mt-1">
            Upload multiple supporting documents at once, extract metadata, and generate intelligent KPI mapping suggestions.
          </p>
        </div>
        {activeBatchId ? (
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={startNewBatch}>
              Start New Batch
            </Button>
            <Link
              to={`/evidence/mapping-review?batch=${activeBatchId}`}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-input bg-brand-600 text-white hover:bg-brand-700"
            >
              Review Mappings
            </Link>
          </div>
        ) : null}
      </div>

      {/* Step 1: Batch context */}
      <div className="bg-surface border border-line rounded-card shadow-card p-5 space-y-4">
        <h2 className="text-base font-semibold text-ink-900">1. Select Batch Context</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label htmlFor="bulk-period" className="block text-sm font-medium text-ink-900 mb-1">
              Reporting Period <span className="text-brand-600">*</span>
            </label>
            <select
              id="bulk-period"
              value={periodId}
              disabled={Boolean(activeBatchId)}
              onChange={(e) => setPeriodId(e.target.value)}
              className="w-full border border-line rounded-input px-3 py-2 text-sm bg-surface"
            >
              <option value="">Select open period…</option>
              {openPeriods.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.period_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="bulk-dept" className="block text-sm font-medium text-ink-900 mb-1">
              Department (optional)
            </label>
            <select
              id="bulk-dept"
              value={deptId}
              disabled={Boolean(activeBatchId)}
              onChange={(e) => setDeptId(e.target.value)}
              className="w-full border border-line rounded-input px-3 py-2 text-sm bg-surface"
            >
              <option value="">All / Auto-detect</option>
              {departments.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.department_name} ({d.department_code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="bulk-notes" className="block text-sm font-medium text-ink-900 mb-1">
              Batch Notes (optional)
            </label>
            <input
              id="bulk-notes"
              type="text"
              value={notes}
              disabled={Boolean(activeBatchId)}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Q1 utility bills & safety logs"
              className="w-full border border-line rounded-input px-3 py-2 text-sm"
            />
          </div>
        </div>
      </div>

      {/* Step 2: Drag-and-drop uploader */}
      <div className="bg-surface border border-line rounded-card shadow-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-ink-900">2. Upload Supporting Documents</h2>
          <div className="flex items-center gap-2">
            {failedCount > 0 ? (
              <Button variant="secondary" size="sm" icon={RefreshCw} onClick={retryFailedFiles}>
                Retry Failed ({failedCount})
              </Button>
            ) : null}
            <Button
              variant="primary"
              icon={UploadCloud}
              loading={uploadMutation.isPending}
              disabled={readyCount === 0 || !periodId}
              onClick={() => uploadMutation.mutate()}
            >
              Upload {readyCount > 0 ? `(${readyCount} files)` : 'Batch'}
            </Button>
          </div>
        </div>

        <div
          {...getRootProps()}
          className={clsx(
            'border-2 border-dashed rounded-card p-8 text-center transition-colors cursor-pointer',
            isDragActive ? 'border-brand-600 bg-brand-50' : 'border-line bg-surface-muted hover:border-ink-500',
          )}
        >
          <input {...getInputProps()} aria-label="Select multiple evidence files" />
          <UploadCloud className="w-10 h-10 text-brand-600 mx-auto mb-2" aria-hidden="true" />
          <p className="text-sm font-semibold text-ink-900">
            Drag &amp; drop multiple evidence files here, or click to browse
          </p>
          <p className="text-xs text-ink-500 mt-1">
            PDF, PNG, JPG, XLSX, CSV, DOCX · up to 10 MB per file · automatic SHA-256 duplicate detection
          </p>
        </div>

        {overallPct > 0 && uploadMutation.isPending ? (
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-ink-500">
              <span>Overall upload progress</span>
              <span>{overallPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-gray-200 overflow-hidden">
              <div className="h-full bg-brand-600 transition-all" style={{ width: `${overallPct}%` }} />
            </div>
          </div>
        ) : null}

        {files.length > 0 ? (
          <div className="border border-line rounded-input divide-y divide-line overflow-hidden">
            {files.map((item) => (
              <div key={item.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
                <div className="flex items-center gap-3 min-w-0">
                  <FileText className="w-4 h-4 text-ink-500 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="font-medium text-ink-900 truncate">{item.file.name}</p>
                    <p className="text-xs text-ink-500">
                      {formatBytes(item.file.size)}
                      {item.error ? ` · ${item.error}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {item.status === 'ready' ? (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 font-medium">Ready</span>
                  ) : item.status === 'uploading' ? (
                    <span className="text-xs text-brand-600 font-medium">{item.progress}%</span>
                  ) : item.status === 'queued' ? (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-700 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Queued
                    </span>
                  ) : item.status === 'duplicate' ? (
                    <MappingStatusBadge status="Duplicate" />
                  ) : (
                    <MappingStatusBadge status="Failed" />
                  )}
                  <button
                    type="button"
                    onClick={() => setPreviewLocalFile(item.file)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border border-line hover:bg-gray-100 text-ink-900"
                    title={`Preview ${item.file.name}`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Preview</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFile(item.id)}
                    className="p-1 text-ink-500 hover:text-red-700 rounded"
                    aria-label={`Remove ${item.file.name}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {/* Active batch processing status */}
        {activeBatch ? (
          <div className="p-4 rounded-input bg-surface-muted border border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm text-ink-900">Batch {activeBatch.batch_code}</span>
                <MappingStatusBadge status={activeBatch.status} />
              </div>
              <p className="text-xs text-ink-500">
                Total: {activeBatch.total_files} · Processed: {activeBatch.processed_files} · Suggested/Review: {activeBatch.suggested_files} · Duplicate: {activeBatch.duplicate_files} · Failed: {activeBatch.failed_files}
              </p>
            </div>
            <Link
              to={`/evidence/mapping-review?batch=${activeBatch.id}`}
              className="text-xs font-semibold text-brand-600 hover:underline whitespace-nowrap"
            >
              Open in Mapping Review →
            </Link>
          </div>
        ) : null}
      </div>

      {/* Step 3: Mapping options (Saved / Upload New / Auto-Detect) */}
      <div className="bg-surface border border-line rounded-card shadow-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink-900 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-brand-600" />
              <span>3. KPI Mapping Method</span>
            </h2>
            <p className="text-xs text-ink-500 mt-1">
              Reuse a saved mapping template, upload a new CSV/XLSX template, or automatically detect the best match.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" icon={Download} onClick={() => handleDownloadTemplate('xlsx')}>
              XLSX Template
            </Button>
            <Button variant="secondary" size="sm" icon={Download} onClick={() => handleDownloadTemplate('csv')}>
              CSV Template
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            ['saved', 'Use Saved Template'],
            ['upload', 'Upload New CSV/XLSX'],
            ['auto', 'Auto-Detect Template'],
          ].map(([mode, lbl]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setMappingMode(mode)}
              className={clsx(
                'px-3 py-1.5 rounded-input text-xs font-semibold border transition-colors',
                mappingMode === mode
                  ? 'bg-brand-600 text-white border-brand-600'
                  : 'bg-surface text-ink-900 border-line hover:bg-surface-muted',
              )}
            >
              {lbl}
            </button>
          ))}
        </div>

        {mappingMode === 'saved' ? (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-3">
              <select
                value={selectedTemplateId}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
                className="flex-1 border border-line rounded-input px-3 py-2 text-sm bg-surface"
              >
                <option value="">Select a saved mapping template…</option>
                {savedTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.template_name} (v{t.version} · {t.scope} · {t.document_type})
                  </option>
                ))}
              </select>
              <Button
                variant="primary"
                size="sm"
                disabled={!selectedTemplateId || !activeBatchId}
                loading={applySavedMutation.isPending}
                onClick={() => applySavedMutation.mutate(selectedTemplateId)}
              >
                Apply Saved Template
              </Button>
            </div>
            {chosenTemplate ? (
              <div className="p-3 rounded-input bg-surface-muted border border-line text-xs space-y-1.5">
                <div className="font-semibold text-ink-900">
                  Preview: {chosenTemplate.template_name} (v{chosenTemplate.version}) — {(chosenTemplate.mapping_rules || []).length} rule(s)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(chosenTemplate.mapping_rules || []).map((r, i) => (
                    <span key={i} className="px-2 py-0.5 rounded bg-white border border-line">
                      {r.source_column} → <strong className="font-mono">{r.kpi_code}</strong> ({r.unit || 'any'})
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : mappingMode === 'auto' ? (
          <div className="space-y-3">
            <Button
              variant="secondary"
              size="sm"
              icon={Sparkles}
              loading={recommendMutation.isPending}
              onClick={() => recommendMutation.mutate()}
            >
              Detect Suitable Templates
            </Button>
            {recommended.length > 0 ? (
              <div className="space-y-2">
                {recommended.map((rec) => (
                  <div key={rec.id} className="p-3 rounded border border-line bg-surface-muted flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold text-ink-900">
                        {rec.template_name} (v{rec.version}) · {Math.round(rec.confidence_score * 100)}% match
                      </div>
                      <div className="text-ink-500">{rec.reasons.join(' · ')}</div>
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!activeBatchId}
                      loading={applySavedMutation.isPending}
                      onClick={() => applySavedMutation.mutate(rec.id)}
                    >
                      Apply
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <input
              type="file"
              accept=".csv,.xlsx"
              aria-label="Upload mapping template"
              onChange={(e) => setTemplateFile(e.target.files?.[0] || null)}
              className="text-sm text-ink-900 file:mr-3 file:px-3 file:py-1.5 file:rounded-input file:border file:border-line file:bg-surface-muted file:text-xs file:font-medium"
            />
            {templateFile ? (
              <Button variant="secondary" size="sm" icon={Eye} onClick={() => setPreviewLocalFile(templateFile)}>
                Preview
              </Button>
            ) : null}
            <Button
              variant="primary"
              size="sm"
              loading={templateMutation.isPending}
              disabled={!templateFile || !activeBatchId}
              onClick={() => templateMutation.mutate()}
            >
              Validate &amp; Apply Template
            </Button>
          </div>
        )}

        {templateResult ? (
          <div className="p-4 rounded-input border border-line bg-surface-muted space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-4">
              <span className="font-semibold text-emerald-700">Valid rows: {templateResult.valid_count}</span>
              <span className="font-semibold text-red-700">Error rows: {templateResult.error_count}</span>
            </div>
            {templateResult.error_rows?.length > 0 ? (
              <div className="space-y-1.5">
                {templateResult.error_rows.map((er) => (
                  <div key={er.row} className="p-2.5 rounded bg-red-50 border border-red-200 text-xs text-red-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                    <div>
                      <strong>Row {er.row}</strong> ({er.file_name || 'no file'} → {er.kpi_code || 'no KPI'}): {er.errors.join(' · ')}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <LocalFilePreviewModal file={previewLocalFile} onClose={() => setPreviewLocalFile(null)} />
    </div>
  );
}
