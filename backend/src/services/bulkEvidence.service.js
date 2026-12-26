'use strict';

const crypto = require('crypto');
const { Readable } = require('stream');
const ExcelJS = require('exceljs');
const csv = require('fast-csv');
const mongoose = require('mongoose');
const env = require('../config/env');
const {
  ROLES,
  RECORD_STATUS,
  PERIOD_STATUS,
  MAPPING_STATUS,
  BATCH_STATUS,
  JOB_STATUS,
} = require('../config/constants');
const ApiError = require('../utils/ApiError');
const withTransaction = require('../utils/withTransaction');
const { parsePagination, buildMeta, searchRegex } = require('../utils/pagination');
const { sha256 } = require('../utils/hash');
const storage = require('../storage');
const audit = require('./audit.service');
const logger = require('../utils/logger');
const { detectMime, sanitizeFileName } = require('./evidence.service');
const { hasRole } = require('./recordAccess');
const { extractAndClassify } = require('./documentExtractor.service');
const { generateSuggestions, unitsCompatible } = require('./kpiMapping.service');
const {
  Evidence,
  EvidenceBatch,
  EvidenceDocument,
  EvidenceMapping,
  EvidenceProcessingJob,
  Kpi,
  KpiRecord,
  EsgPillar,
  KpiStandardDisclosure,
  ReportingPeriod,
  Department,
} = require('../models');

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const isAdmin = (actor) => hasRole(actor, ROLES.ADMIN);
const isViewerOnly = (actor) =>
  hasRole(actor, ROLES.VIEWER) &&
  !hasRole(actor, ROLES.ADMIN) &&
  !hasRole(actor, ROLES.DATA_OWNER) &&
  !hasRole(actor, ROLES.APPROVER);

function generateBatchCode() {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `EVB-${datePart}-${rand}`;
}

/** Recalculate batch counters & status from its active documents and jobs. */
async function refreshBatchStats(batchId) {
  const [docs, jobs] = await Promise.all([
    EvidenceDocument.find({ batch_id: batchId, is_active: true }).select('mapping_status is_duplicate extraction_status').lean(),
    EvidenceProcessingJob.find({ batch_id: batchId }).select('status').lean(),
  ]);

  const total = docs.length;
  const duplicate_files = docs.filter((d) => d.is_duplicate).length;
  const failed_files = docs.filter((d) => d.mapping_status === MAPPING_STATUS.FAILED || d.extraction_status === 'Failed').length;
  const confirmed_files = docs.filter((d) => d.mapping_status === MAPPING_STATUS.CONFIRMED).length;
  const suggested_files = docs.filter((d) =>
    [MAPPING_STATUS.SUGGESTED, MAPPING_STATUS.REVIEW_REQUIRED].includes(d.mapping_status),
  ).length;
  const unmapped_files = docs.filter((d) => d.mapping_status === MAPPING_STATUS.UNMAPPED).length;
  const processingJobs = jobs.filter((j) => [JOB_STATUS.QUEUED, JOB_STATUS.PROCESSING].includes(j.status)).length;
  const processed_files = docs.filter((d) => d.mapping_status !== MAPPING_STATUS.PROCESSING).length;

  let status = BATCH_STATUS.PENDING;
  if (total === 0) status = BATCH_STATUS.PENDING;
  else if (processingJobs > 0) status = BATCH_STATUS.PROCESSING;
  else if (failed_files === total) status = BATCH_STATUS.FAILED;
  else if (failed_files > 0) status = BATCH_STATUS.COMPLETED_WITH_ERRORS;
  else status = BATCH_STATUS.COMPLETED;

  await EvidenceBatch.findByIdAndUpdate(batchId, {
    $set: {
      total_files: total,
      processed_files,
      failed_files,
      duplicate_files,
      confirmed_files,
      suggested_files,
      unmapped_files,
      status,
    },
  });
}

// ---------------------------------------------------------------------------
// Batches
// ---------------------------------------------------------------------------

async function createBatch(actor, body) {
  const period = await ReportingPeriod.findOne({
    _id: body.reporting_period_id,
    organization_id: actor.organization_id,
  }).lean();
  if (!period) throw ApiError.notFound('Reporting period not found');
  if (period.period_status === PERIOD_STATUS.CLOSED) {
    throw ApiError.conflict('PERIOD_CLOSED', 'Cannot upload evidence to a closed reporting period');
  }

  let deptId = null;
  if (body.department_id) {
    const dept = await Department.findOne({
      _id: body.department_id,
      organization_id: actor.organization_id,
    }).lean();
    if (!dept) throw ApiError.notFound('Department not found');
    deptId = dept._id;
  }

  const batch = await EvidenceBatch.create({
    batch_code: generateBatchCode(),
    organization_id: actor.organization_id,
    reporting_period_id: period._id,
    department_id: deptId,
    uploaded_by_user_id: actor._id,
    status: BATCH_STATUS.PENDING,
    notes: body.notes || '',
  });

  await audit.log({
    user_id: actor.id,
    organization_id: actor.organization_id,
    entity_name: 'evidence_batch',
    record_id: batch._id,
    action_name: 'BULK_UPLOAD_INITIATED',
    updated_value: {
      batch_code: batch.batch_code,
      reporting_period_id: String(period._id),
      department_id: deptId ? String(deptId) : null,
    },
  });

  return {
    ...batch.toJSON(),
    id: String(batch._id),
    period: { id: String(period._id), period_name: period.period_name, period_status: period.period_status },
  };
}

async function listBatches(actor, query = {}) {
  const { page, limit, skip } = parsePagination(query, {
    defaultSort: '-created_at',
    allowedSort: ['created_at', 'batch_code', 'status'],
  });
  const filter = { organization_id: actor.organization_id };
  if (!isAdmin(actor) && !hasRole(actor, ROLES.APPROVER)) {
    filter.uploaded_by_user_id = actor._id;
  }
  if (query.reporting_period_id) filter.reporting_period_id = oid(query.reporting_period_id);
  if (query.department_id) filter.department_id = oid(query.department_id);
  if (query.status) filter.status = query.status;
  const rx = searchRegex(query.q);
  if (rx) filter.$or = [{ batch_code: rx }, { notes: rx }];

  const [rows, total] = await Promise.all([
    EvidenceBatch.find(filter)
      .sort({ created_at: -1 })
      .skip(skip)
      .limit(limit)
      .populate('reporting_period_id', 'period_name period_status')
      .populate('department_id', 'department_name department_code')
      .populate('uploaded_by_user_id', 'display_name email')
      .lean(),
    EvidenceBatch.countDocuments(filter),
  ]);

  const data = rows.map((b) => ({
    ...b,
    id: String(b._id),
    period: b.reporting_period_id
      ? { id: String(b.reporting_period_id._id), period_name: b.reporting_period_id.period_name, period_status: b.reporting_period_id.period_status }
      : null,
    department: b.department_id
      ? { id: String(b.department_id._id), department_name: b.department_id.department_name, department_code: b.department_id.department_code }
      : null,
    uploaded_by: b.uploaded_by_user_id
      ? { id: String(b.uploaded_by_user_id._id), display_name: b.uploaded_by_user_id.display_name }
      : null,
  }));
  return { data, meta: buildMeta({ page, limit }, total) };
}

async function getBatch(actor, batchId) {
  const batch = await EvidenceBatch.findOne({
    _id: batchId,
    organization_id: actor.organization_id,
  })
    .populate('reporting_period_id', 'period_name period_status')
    .populate('department_id', 'department_name department_code')
    .populate('uploaded_by_user_id', 'display_name email')
    .lean();
  if (!batch) throw ApiError.notFound('Evidence batch not found');
  if (
    !isAdmin(actor) &&
    !hasRole(actor, ROLES.APPROVER) &&
    String(batch.uploaded_by_user_id?._id || batch.uploaded_by_user_id) !== String(actor.id)
  ) {
    throw ApiError.notFound('Evidence batch not found');
  }

  const jobs = await EvidenceProcessingJob.find({ batch_id: batch._id }).lean();
  const jobSummary = {
    queued: jobs.filter((j) => j.status === JOB_STATUS.QUEUED).length,
    processing: jobs.filter((j) => j.status === JOB_STATUS.PROCESSING).length,
    completed: jobs.filter((j) => j.status === JOB_STATUS.COMPLETED).length,
    failed: jobs.filter((j) => j.status === JOB_STATUS.FAILED).length,
  };

  return {
    ...batch,
    id: String(batch._id),
    period: batch.reporting_period_id
      ? { id: String(batch.reporting_period_id._id), period_name: batch.reporting_period_id.period_name, period_status: batch.reporting_period_id.period_status }
      : null,
    department: batch.department_id
      ? { id: String(batch.department_id._id), department_name: batch.department_id.department_name, department_code: batch.department_id.department_code }
      : null,
    uploaded_by: batch.uploaded_by_user_id
      ? { id: String(batch.uploaded_by_user_id._id), display_name: batch.uploaded_by_user_id.display_name }
      : null,
    job_summary: jobSummary,
  };
}

// ---------------------------------------------------------------------------
// Async Document Processing Job
// ---------------------------------------------------------------------------

async function readStoredBuffer(storageKey) {
  const stream = storage.createReadStream(storageKey);
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function processDocumentJob({ actor, jobId, documentId }) {
  const job = await EvidenceProcessingJob.findById(jobId);
  const doc = await EvidenceDocument.findById(documentId);
  if (!job || !doc || !doc.is_active) return null;

  job.status = JOB_STATUS.PROCESSING;
  job.attempts += 1;
  job.started_at = new Date();
  job.last_error = null;
  await job.save();

  doc.extraction_status = 'Processing';
  await doc.save();

  try {
    const buffer = await readStoredBuffer(doc.storage_key);
    const result = await extractAndClassify({
      buffer,
      mimeType: doc.mime_type,
      fileName: doc.file_name,
    });

    doc.document_type = result.document_type;
    doc.classification_confidence = result.classification_confidence;
    doc.extraction_status = result.extraction_status;
    doc.extracted_data = result.extracted_data;
    doc.extraction_error = null;
    await doc.save();

    await audit.log({
      user_id: actor.id,
      organization_id: doc.organization_id,
      entity_name: 'evidence_document',
      record_id: doc._id,
      action_name: 'CLASSIFY_DOCUMENT',
      updated_value: {
        document_type: result.document_type,
        confidence: result.classification_confidence,
      },
    });
    await audit.log({
      user_id: actor.id,
      organization_id: doc.organization_id,
      entity_name: 'evidence_document',
      record_id: doc._id,
      action_name: 'EXTRACT_DOCUMENT',
      updated_value: {
        extraction_method: result.extracted_data.extraction_method,
        ocr_status: result.extracted_data.ocr_status,
        measurement_value: result.extracted_data.measurement_value,
        unit: result.extracted_data.unit,
        unavailable_fields: result.extracted_data.unavailable_fields,
      },
    });

    // Generate KPI mapping suggestions (skip creating suggestions if already confirmed)
    const hasConfirmed = await EvidenceMapping.exists({
      document_id: doc._id,
      mapping_status: MAPPING_STATUS.CONFIRMED,
      is_active: true,
    });

    if (!hasConfirmed) {
      // Remove stale unconfirmed auto-suggestions before re-generating on retry
      await EvidenceMapping.deleteMany({
        document_id: doc._id,
        mapping_status: { $in: [MAPPING_STATUS.SUGGESTED, MAPPING_STATUS.REVIEW_REQUIRED, MAPPING_STATUS.UNMAPPED] },
        mapping_method: { $in: ['exact_code', 'rule_based', 'ai_assisted'] },
      });

      const suggestions = await generateSuggestions({
        actor,
        doc,
        periodId: doc.reporting_period_id,
        departmentId: doc.department_id,
      });

      if (doc.is_duplicate) {
        doc.mapping_status = MAPPING_STATUS.DUPLICATE;
      } else if (suggestions.length > 0) {
        const docsToCreate = suggestions.map((s) => ({
          organization_id: doc.organization_id,
          document_id: doc._id,
          kpi_id: s.kpi._id,
          kpi_record_id: s.rec ? s.rec._id : null,
          reporting_period_id: s.period ? s.period._id : doc.reporting_period_id,
          mapping_method: s.mapping_method,
          confidence_score: s.confidence_score,
          explanation: s.explanation,
          mapping_status: s.mapping_status,
          extracted_value: s.extracted_value,
          extracted_unit: s.extracted_unit,
          is_primary: s.is_primary,
        }));
        await EvidenceMapping.insertMany(docsToCreate, { ordered: false }).catch((err) => {
          if (err.code !== 11000) throw err;
        });
        doc.mapping_status = suggestions[0].mapping_status;

        await audit.log({
          user_id: actor.id,
          organization_id: doc.organization_id,
          entity_name: 'evidence_document',
          record_id: doc._id,
          action_name: 'SUGGEST_MAPPING',
          updated_value: {
            suggestions_count: suggestions.length,
            top_kpi_code: suggestions[0].kpi.kpi_code,
            confidence: suggestions[0].confidence_score,
            status: suggestions[0].mapping_status,
          },
        });
      } else {
        doc.mapping_status = MAPPING_STATUS.UNMAPPED;
      }
      await doc.save();
    }

    job.status = JOB_STATUS.COMPLETED;
    job.completed_at = new Date();
    await job.save();
  } catch (err) {
    logger.warn({ err, documentId: doc._id }, 'Evidence processing job failed');
    doc.extraction_status = 'Failed';
    doc.extraction_error = err.message || 'Processing error';
    doc.mapping_status = MAPPING_STATUS.FAILED;
    await doc.save();

    job.status = JOB_STATUS.FAILED;
    job.last_error = err.message || 'Processing error';
    job.completed_at = new Date();
    await job.save();

    await audit.log({
      user_id: actor.id,
      organization_id: doc.organization_id,
      entity_name: 'evidence_document',
      record_id: doc._id,
      action_name: 'PROCESSING_FAILED',
      updated_value: { file_name: doc.file_name, error: job.last_error },
    });
  } finally {
    await refreshBatchStats(doc.batch_id);
  }
  return doc;
}

// ---------------------------------------------------------------------------
// Bulk Upload
// ---------------------------------------------------------------------------

async function uploadFilesToBatch(actor, batchId, files, { sync = false } = {}) {
  const batch = await EvidenceBatch.findOne({
    _id: batchId,
    organization_id: actor.organization_id,
  });
  if (!batch) throw ApiError.notFound('Evidence batch not found');

  const period = await ReportingPeriod.findById(batch.reporting_period_id).lean();
  if (!period || period.period_status === PERIOD_STATUS.CLOSED) {
    throw ApiError.conflict('PERIOD_CLOSED', 'Cannot upload evidence to a closed reporting period');
  }

  if (!files || !files.length) {
    throw ApiError.badRequest('VALIDATION_ERROR', 'Attach at least one file in "files"', [
      { field: 'files', message: 'At least one file is required' },
    ]);
  }

  const results = [];
  const jobsToRun = [];

  for (const file of files) {
    const safeName = sanitizeFileName(file.originalname);
    if (!file.buffer || !file.buffer.length) {
      results.push({ file_name: safeName, status: 'failed', error: 'Empty file' });
      continue;
    }

    const mime = await detectMime(file);
    if (!mime) {
      results.push({
        file_name: safeName,
        status: 'failed',
        error: 'Unsupported file type. Allowed: PDF, PNG, JPG, CSV, XLSX, DOCX',
      });
      continue;
    }

    const hash = sha256(file.buffer);
    const existing = await EvidenceDocument.findOne({
      organization_id: actor.organization_id,
      file_hash: hash,
      is_active: true,
    }).lean();

    let storageKey;
    let isDuplicate = false;
    let duplicateOf = null;

    if (existing) {
      isDuplicate = true;
      duplicateOf = existing._id;
      storageKey = existing.storage_key; // Reuse physical file — do not duplicate storage
    } else {
      storageKey = `org/${actor.organization_id}/bulk/${batch._id}/${crypto.randomUUID()}`;
      await storage.put(storageKey, file.buffer);
    }

    const doc = await EvidenceDocument.create({
      organization_id: actor.organization_id,
      batch_id: batch._id,
      reporting_period_id: batch.reporting_period_id,
      department_id: batch.department_id,
      uploaded_by_user_id: actor._id,
      file_name: safeName,
      storage_key: storageKey,
      file_hash: hash,
      mime_type: mime,
      file_size_bytes: file.size || file.buffer.length,
      is_duplicate: isDuplicate,
      duplicate_of_document_id: duplicateOf,
      extraction_status: isDuplicate ? 'Completed' : 'Pending',
      mapping_status: isDuplicate ? MAPPING_STATUS.DUPLICATE : MAPPING_STATUS.PROCESSING,
      extracted_data: isDuplicate ? existing.extracted_data : {},
      document_type: isDuplicate ? existing.document_type : 'Other Supporting Evidence',
      classification_confidence: isDuplicate ? existing.classification_confidence : 0,
    });

    await audit.log({
      user_id: actor.id,
      organization_id: actor.organization_id,
      entity_name: 'evidence_document',
      record_id: doc._id,
      action_name: isDuplicate ? 'DUPLICATE_DETECTED' : 'UPLOAD_EVIDENCE',
      updated_value: {
        batch_id: String(batch._id),
        file_name: safeName,
        file_hash: hash,
        mime_type: mime,
        is_duplicate: isDuplicate,
        duplicate_of_document_id: duplicateOf ? String(duplicateOf) : null,
      },
    });

    if (isDuplicate) {
      results.push({
        file_name: safeName,
        document_id: String(doc._id),
        status: 'duplicate',
        duplicate_of_document_id: String(duplicateOf),
      });
    } else {
      const job = await EvidenceProcessingJob.create({
        organization_id: actor.organization_id,
        batch_id: batch._id,
        document_id: doc._id,
        status: JOB_STATUS.QUEUED,
      });
      jobsToRun.push({ jobId: job._id, documentId: doc._id });
      results.push({
        file_name: safeName,
        document_id: String(doc._id),
        job_id: String(job._id),
        status: 'queued',
      });
    }
  }

  await refreshBatchStats(batch._id);

  if (sync) {
    for (const j of jobsToRun) {
      await processDocumentJob({ actor, jobId: j.jobId, documentId: j.documentId });
    }
  } else if (jobsToRun.length > 0) {
    setImmediate(async () => {
      for (const j of jobsToRun) {
        await processDocumentJob({ actor, jobId: j.jobId, documentId: j.documentId }).catch((e) =>
          logger.error({ err: e, jobId: j.jobId }, 'Unhandled background job error'),
        );
      }
    });
  }

  const updatedBatch = await getBatch(actor, batch._id);
  return { batch: updatedBatch, results };
}

// ---------------------------------------------------------------------------
// Retries
// ---------------------------------------------------------------------------

async function retryDocument(actor, documentId, { sync = false } = {}) {
  const doc = await EvidenceDocument.findOne({
    _id: documentId,
    organization_id: actor.organization_id,
    is_active: true,
  });
  if (!doc) throw ApiError.notFound('Evidence document not found');
  if (!isAdmin(actor) && String(doc.uploaded_by_user_id) !== String(actor.id)) {
    throw ApiError.forbidden('FORBIDDEN', 'Only the uploader or an Admin can retry processing');
  }

  const job = await EvidenceProcessingJob.create({
    organization_id: actor.organization_id,
    batch_id: doc.batch_id,
    document_id: doc._id,
    status: JOB_STATUS.QUEUED,
  });

  doc.mapping_status = MAPPING_STATUS.PROCESSING;
  doc.extraction_status = 'Pending';
  doc.extraction_error = null;
  await doc.save();
  await refreshBatchStats(doc.batch_id);

  if (sync) {
    await processDocumentJob({ actor, jobId: job._id, documentId: doc._id });
  } else {
    setImmediate(() => {
      processDocumentJob({ actor, jobId: job._id, documentId: doc._id }).catch(() => {});
    });
  }

  return getDocumentDetail(actor, doc._id);
}

async function retryBatchFailures(actor, batchId, { sync = false } = {}) {
  const failedDocs = await EvidenceDocument.find({
    batch_id: batchId,
    organization_id: actor.organization_id,
    is_active: true,
    mapping_status: MAPPING_STATUS.FAILED,
  }).lean();

  let retried = 0;
  for (const d of failedDocs) {
    await retryDocument(actor, d._id, { sync });
    retried += 1;
  }
  return { retried_count: retried, batch: await getBatch(actor, batchId) };
}

// ---------------------------------------------------------------------------
// Mapping Review & Document Details
// ---------------------------------------------------------------------------

async function hydrateDisclosuresByKpiIds(kpiIds) {
  if (!kpiIds.length) return new Map();
  const rows = await KpiStandardDisclosure.find({ kpi_id: { $in: kpiIds } })
    .populate({
      path: 'standard_disclosure_id',
      populate: { path: 'esg_standard_id', select: 'standard_code' },
    })
    .lean();
  const map = new Map();
  for (const r of rows) {
    if (!r.standard_disclosure_id) continue;
    const key = String(r.kpi_id);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({
      id: String(r.standard_disclosure_id._id),
      disclosure_code: r.standard_disclosure_id.disclosure_code,
      standard_code: r.standard_disclosure_id.esg_standard_id?.standard_code || '',
    });
  }
  return map;
}

async function listMappings(actor, query = {}) {
  const { page, limit, skip } = parsePagination(query, {
    defaultSort: '-created_at',
    allowedSort: ['created_at', 'mapping_status', 'file_name'],
  });

  const docFilter = {
    organization_id: oid(actor.organization_id),
    is_active: true,
  };
  if (query.batch_id) docFilter.batch_id = oid(query.batch_id);
  if (query.reporting_period_id) docFilter.reporting_period_id = oid(query.reporting_period_id);
  if (query.department_id) docFilter.department_id = oid(query.department_id);
  if (query.document_type) docFilter.document_type = query.document_type;
  if (query.mapping_status) docFilter.mapping_status = { $in: String(query.mapping_status).split(',') };
  if (isViewerOnly(actor)) {
    docFilter.mapping_status = MAPPING_STATUS.CONFIRMED;
  } else if (!isAdmin(actor) && !hasRole(actor, ROLES.APPROVER)) {
    docFilter.uploaded_by_user_id = actor._id;
  }
  const rx = searchRegex(query.q);
  if (rx) {
    docFilter.$or = [{ file_name: rx }, { document_type: rx }, { 'extracted_data.reference_number': rx }];
  }

  const [docs, total] = await Promise.all([
    EvidenceDocument.find(docFilter)
      .sort({ created_at: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate('reporting_period_id', 'period_name period_status')
      .populate('department_id', 'department_name department_code')
      .populate('uploaded_by_user_id', 'display_name')
      .populate('batch_id', 'batch_code')
      .lean(),
    EvidenceDocument.countDocuments(docFilter),
  ]);

  const docIds = docs.map((d) => d._id);
  const mappings = docIds.length
    ? await EvidenceMapping.find({ document_id: { $in: docIds }, is_active: true })
        .sort({ is_primary: -1, confidence_score: -1 })
        .populate('kpi_id', 'kpi_code kpi_name unit_of_measurement esg_pillar_id')
        .populate('kpi_record_id', 'submission_status actual_value data_owner_user_id approver_user_id')
        .populate('reporting_period_id', 'period_name period_status')
        .lean()
    : [];

  const pillarIds = [...new Set(mappings.map((m) => m.kpi_id?.esg_pillar_id).filter(Boolean).map(String))];
  const kpiIds = [...new Set(mappings.map((m) => m.kpi_id?._id).filter(Boolean))];
  const [pillars, discMap] = await Promise.all([
    pillarIds.length ? EsgPillar.find({ _id: { $in: pillarIds } }).lean() : [],
    hydrateDisclosuresByKpiIds(kpiIds),
  ]);
  const pillarById = new Map(pillars.map((p) => [String(p._id), p]));

  const mappingsByDoc = new Map();
  for (const m of mappings) {
    const key = String(m.document_id);
    if (!mappingsByDoc.has(key)) mappingsByDoc.set(key, []);
    const p = m.kpi_id?.esg_pillar_id ? pillarById.get(String(m.kpi_id.esg_pillar_id)) : null;
    mappingsByDoc.get(key).push({
      id: String(m._id),
      kpi_id: m.kpi_id ? String(m.kpi_id._id) : null,
      kpi_record_id: m.kpi_record_id ? String(m.kpi_record_id._id) : null,
      reporting_period_id: m.reporting_period_id ? String(m.reporting_period_id._id) : null,
      mapping_method: m.mapping_method,
      confidence_score: m.confidence_score,
      explanation: m.explanation,
      mapping_status: m.mapping_status,
      extracted_value: m.extracted_value,
      extracted_unit: m.extracted_unit,
      remarks: m.remarks,
      is_primary: m.is_primary,
      evidence_id: m.evidence_id ? String(m.evidence_id) : null,
      kpi: m.kpi_id
        ? {
            id: String(m.kpi_id._id),
            kpi_code: m.kpi_id.kpi_code,
            kpi_name: m.kpi_id.kpi_name,
            unit_of_measurement: m.kpi_id.unit_of_measurement,
          }
        : null,
      pillar: p ? { id: String(p._id), pillar_code: p.pillar_code, pillar_name: p.pillar_name } : null,
      disclosures: m.kpi_id ? discMap.get(String(m.kpi_id._id)) || [] : [],
      kpi_record: m.kpi_record_id
        ? {
            id: String(m.kpi_record_id._id),
            submission_status: m.kpi_record_id.submission_status,
            actual_value: m.kpi_record_id.actual_value,
          }
        : null,
      period: m.reporting_period_id
        ? {
            id: String(m.reporting_period_id._id),
            period_name: m.reporting_period_id.period_name,
            period_status: m.reporting_period_id.period_status,
          }
        : null,
    });
  }

  const data = docs.map((d) => {
    const docMappings = mappingsByDoc.get(String(d._id)) || [];
    const primary =
      docMappings.find((m) => m.mapping_status === MAPPING_STATUS.CONFIRMED) ||
      docMappings.find((m) => m.is_primary) ||
      docMappings[0] ||
      null;
    return {
      id: String(d._id),
      document_id: String(d._id),
      batch: d.batch_id ? { id: String(d.batch_id._id), batch_code: d.batch_id.batch_code } : null,
      file_name: d.file_name,
      mime_type: d.mime_type,
      file_size_bytes: d.file_size_bytes,
      file_hash: d.file_hash,
      is_duplicate: d.is_duplicate,
      document_type: d.document_type,
      classification_confidence: d.classification_confidence,
      extraction_status: d.extraction_status,
      extraction_error: d.extraction_error,
      extracted_data: d.extracted_data,
      mapping_status: d.mapping_status,
      created_at: d.created_at,
      period: d.reporting_period_id
        ? { id: String(d.reporting_period_id._id), period_name: d.reporting_period_id.period_name, period_status: d.reporting_period_id.period_status }
        : null,
      department: d.department_id
        ? { id: String(d.department_id._id), department_name: d.department_id.department_name, department_code: d.department_id.department_code }
        : null,
      uploaded_by: d.uploaded_by_user_id
        ? { id: String(d.uploaded_by_user_id._id), display_name: d.uploaded_by_user_id.display_name }
        : null,
      primary_mapping: primary,
      mappings: docMappings,
    };
  });

  return { data, meta: buildMeta({ page, limit }, total) };
}

async function getDocumentDetail(actor, documentId) {
  const res = await listMappings(actor, { limit: 1, page: 1 });
  // Direct fetch with org scoping
  const doc = await EvidenceDocument.findOne({
    _id: documentId,
    organization_id: actor.organization_id,
    is_active: true,
  })
    .populate('reporting_period_id', 'period_name period_status')
    .populate('department_id', 'department_name department_code')
    .populate('uploaded_by_user_id', 'display_name')
    .populate('batch_id', 'batch_code')
    .lean();
  if (!doc) throw ApiError.notFound('Evidence document not found');
  if (
    isViewerOnly(actor) &&
    doc.mapping_status !== MAPPING_STATUS.CONFIRMED
  ) {
    throw ApiError.notFound('Evidence document not found');
  }
  if (
    !isAdmin(actor) &&
    !hasRole(actor, ROLES.APPROVER) &&
    !isViewerOnly(actor) &&
    String(doc.uploaded_by_user_id?._id || doc.uploaded_by_user_id) !== String(actor.id)
  ) {
    throw ApiError.notFound('Evidence document not found');
  }

  const mappings = await EvidenceMapping.find({ document_id: doc._id, is_active: true })
    .sort({ is_primary: -1, confidence_score: -1 })
    .populate('kpi_id', 'kpi_code kpi_name unit_of_measurement esg_pillar_id')
    .populate('kpi_record_id', 'submission_status actual_value')
    .populate('reporting_period_id', 'period_name period_status')
    .populate('confirmed_by_user_id', 'display_name')
    .lean();

  const kpiIds = [...new Set(mappings.map((m) => m.kpi_id?._id).filter(Boolean))];
  const pillarIds = [...new Set(mappings.map((m) => m.kpi_id?.esg_pillar_id).filter(Boolean).map(String))];
  const [pillars, discMap] = await Promise.all([
    pillarIds.length ? EsgPillar.find({ _id: { $in: pillarIds } }).lean() : [],
    hydrateDisclosuresByKpiIds(kpiIds),
  ]);
  const pillarById = new Map(pillars.map((p) => [String(p._id), p]));

  void res;
  return {
    id: String(doc._id),
    batch: doc.batch_id ? { id: String(doc.batch_id._id), batch_code: doc.batch_id.batch_code } : null,
    file_name: doc.file_name,
    mime_type: doc.mime_type,
    file_size_bytes: doc.file_size_bytes,
    file_hash: doc.file_hash,
    is_duplicate: doc.is_duplicate,
    document_type: doc.document_type,
    classification_confidence: doc.classification_confidence,
    extraction_status: doc.extraction_status,
    extraction_error: doc.extraction_error,
    extracted_data: doc.extracted_data,
    mapping_status: doc.mapping_status,
    created_at: doc.created_at,
    period: doc.reporting_period_id
      ? { id: String(doc.reporting_period_id._id), period_name: doc.reporting_period_id.period_name, period_status: doc.reporting_period_id.period_status }
      : null,
    department: doc.department_id
      ? { id: String(doc.department_id._id), department_name: doc.department_id.department_name, department_code: doc.department_id.department_code }
      : null,
    uploaded_by: doc.uploaded_by_user_id
      ? { id: String(doc.uploaded_by_user_id._id), display_name: doc.uploaded_by_user_id.display_name }
      : null,
    mappings: mappings.map((m) => {
      const p = m.kpi_id?.esg_pillar_id ? pillarById.get(String(m.kpi_id.esg_pillar_id)) : null;
      return {
        id: String(m._id),
        mapping_method: m.mapping_method,
        confidence_score: m.confidence_score,
        explanation: m.explanation,
        mapping_status: m.mapping_status,
        extracted_value: m.extracted_value,
        extracted_unit: m.extracted_unit,
        remarks: m.remarks,
        is_primary: m.is_primary,
        evidence_id: m.evidence_id ? String(m.evidence_id) : null,
        confirmed_at: m.confirmed_at,
        confirmed_by: m.confirmed_by_user_id
          ? { id: String(m.confirmed_by_user_id._id), display_name: m.confirmed_by_user_id.display_name }
          : null,
        kpi: m.kpi_id
          ? {
              id: String(m.kpi_id._id),
              kpi_code: m.kpi_id.kpi_code,
              kpi_name: m.kpi_id.kpi_name,
              unit_of_measurement: m.kpi_id.unit_of_measurement,
            }
          : null,
        pillar: p ? { id: String(p._id), pillar_code: p.pillar_code, pillar_name: p.pillar_name } : null,
        disclosures: m.kpi_id ? discMap.get(String(m.kpi_id._id)) || [] : [],
        kpi_record: m.kpi_record_id
          ? {
              id: String(m.kpi_record_id._id),
              submission_status: m.kpi_record_id.submission_status,
              actual_value: m.kpi_record_id.actual_value,
            }
          : null,
        period: m.reporting_period_id
          ? {
              id: String(m.reporting_period_id._id),
              period_name: m.reporting_period_id.period_name,
              period_status: m.reporting_period_id.period_status,
            }
          : null,
      };
    }),
  };
}

/** Secure preview / download stream for any authorised bulk evidence document. */
async function openDocumentDownload(actor, documentId, { inline = false } = {}) {
  const doc = await EvidenceDocument.findOne({
    _id: documentId,
    organization_id: actor.organization_id,
    is_active: true,
  }).lean();
  if (!doc) throw ApiError.notFound('Evidence document not found');

  if (isViewerOnly(actor)) {
    // Viewers may only view documents confirmed & linked to approved KPI records
    const confirmed = await EvidenceMapping.find({
      document_id: doc._id,
      mapping_status: MAPPING_STATUS.CONFIRMED,
      is_active: true,
    })
      .populate('kpi_record_id', 'submission_status')
      .lean();
    const hasApproved = confirmed.some((m) => m.kpi_record_id?.submission_status === RECORD_STATUS.APPROVED);
    if (!hasApproved) throw ApiError.notFound('Evidence document not found');
  } else if (
    !isAdmin(actor) &&
    !hasRole(actor, ROLES.APPROVER) &&
    String(doc.uploaded_by_user_id) !== String(actor.id)
  ) {
    // Check if Data Owner owns any linked KPI record
    const linked = await EvidenceMapping.find({ document_id: doc._id, is_active: true })
      .populate('kpi_record_id', 'data_owner_user_id')
      .lean();
    const ownsOne = linked.some((m) => String(m.kpi_record_id?.data_owner_user_id) === String(actor.id));
    if (!ownsOne) throw ApiError.notFound('Evidence document not found');
  }

  const canInline = inline && (doc.mime_type === 'application/pdf' || doc.mime_type.startsWith('image/'));
  let stream;
  try {
    stream = storage.createReadStream(doc.storage_key);
  } catch (err) {
    if (err.code === 'ENOENT') throw ApiError.notFound('Stored file is missing');
    throw err;
  }
  const encoded = encodeURIComponent(doc.file_name);
  return {
    stream,
    headers: {
      'Content-Type': doc.mime_type || 'application/octet-stream',
      'Content-Length': doc.file_size_bytes || undefined,
      'Content-Disposition': `${canInline ? 'inline' : 'attachment'}; filename="${doc.file_name.replace(/"/g, '')}"; filename*=UTF-8''${encoded}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  };
}

// ---------------------------------------------------------------------------
// Mapping Mutations (Modify, Manual Assign, Confirm, Reject, Remove)
// ---------------------------------------------------------------------------

async function assertRecordModifiable(actor, recordId, session = null) {
  const rec = await KpiRecord.findOne({
    _id: recordId,
    organization_id: actor.organization_id,
  }).session(session);
  if (!rec) throw ApiError.notFound('KPI record not found');

  const period = await ReportingPeriod.findById(rec.reporting_period_id).session(session).lean();
  if (!period || period.period_status === PERIOD_STATUS.CLOSED) {
    throw ApiError.conflict('PERIOD_CLOSED', 'Cannot modify evidence mappings for a closed reporting period');
  }
  if (!isAdmin(actor) && String(rec.data_owner_user_id) !== String(actor.id)) {
    throw ApiError.forbidden('FORBIDDEN', 'You can only map evidence to KPI records assigned to you');
  }
  if (![RECORD_STATUS.IN_PROGRESS, RECORD_STATUS.REJECTED].includes(rec.submission_status)) {
    throw ApiError.conflict('RECORD_LOCKED', `KPI record is ${rec.submission_status} and cannot receive new evidence`);
  }
  return { rec, period };
}

async function updateMapping(actor, mappingId, body) {
  const mapping = await EvidenceMapping.findOne({
    _id: mappingId,
    organization_id: actor.organization_id,
    is_active: true,
  });
  if (!mapping) throw ApiError.notFound('Evidence mapping not found');
  if (mapping.mapping_status === MAPPING_STATUS.CONFIRMED) {
    throw ApiError.conflict('MAPPING_LOCKED', 'Confirmed mappings cannot be edited');
  }

  const prev = {
    kpi_id: mapping.kpi_id ? String(mapping.kpi_id) : null,
    kpi_record_id: mapping.kpi_record_id ? String(mapping.kpi_record_id) : null,
    reporting_period_id: mapping.reporting_period_id ? String(mapping.reporting_period_id) : null,
    extracted_value: mapping.extracted_value,
    extracted_unit: mapping.extracted_unit,
    remarks: mapping.remarks,
  };

  if (body.kpi_record_id) {
    const { rec, period } = await assertRecordModifiable(actor, body.kpi_record_id);
    mapping.kpi_record_id = rec._id;
    mapping.kpi_id = rec.kpi_id;
    mapping.reporting_period_id = period._id;
  } else if (body.reporting_period_id || body.kpi_id) {
    const targetPeriodId = body.reporting_period_id || mapping.reporting_period_id;
    const targetKpiId = body.kpi_id || mapping.kpi_id;
    if (targetPeriodId) {
      const period = await ReportingPeriod.findOne({
        _id: targetPeriodId,
        organization_id: actor.organization_id,
      }).lean();
      if (!period) throw ApiError.notFound('Reporting period not found');
      if (period.period_status === PERIOD_STATUS.CLOSED) {
        throw ApiError.conflict('PERIOD_CLOSED', 'Cannot move mapping to a closed reporting period');
      }
      mapping.reporting_period_id = period._id;
    }
    if (targetKpiId) {
      const kpi = await Kpi.findOne({
        _id: targetKpiId,
        organization_id: actor.organization_id,
        is_active: true,
      }).lean();
      if (!kpi) throw ApiError.notFound('KPI not found');
      mapping.kpi_id = kpi._id;
    }
    if (mapping.kpi_id && mapping.reporting_period_id) {
      const rec = await KpiRecord.findOne({
        organization_id: actor.organization_id,
        kpi_id: mapping.kpi_id,
        reporting_period_id: mapping.reporting_period_id,
      }).lean();
      mapping.kpi_record_id = rec ? rec._id : null;
    }
  }

  if (body.extracted_value !== undefined) mapping.extracted_value = body.extracted_value;
  if (body.extracted_unit !== undefined) mapping.extracted_unit = body.extracted_unit;
  if (body.remarks !== undefined) mapping.remarks = body.remarks;
  mapping.mapping_method = 'manual';
  mapping.mapping_status = MAPPING_STATUS.REVIEW_REQUIRED;
  mapping.confidence_score = 1;
  mapping.explanation = 'Updated manually by user';
  await mapping.save();

  await EvidenceDocument.findByIdAndUpdate(mapping.document_id, {
    $set: {
      mapping_status: MAPPING_STATUS.REVIEW_REQUIRED,
      ...(mapping.reporting_period_id ? { reporting_period_id: mapping.reporting_period_id } : {}),
    },
  });

  await audit.log({
    user_id: actor.id,
    organization_id: actor.organization_id,
    entity_name: 'evidence_mapping',
    record_id: mapping._id,
    action_name: 'MODIFY_MAPPING',
    previous_value: prev,
    updated_value: {
      kpi_id: mapping.kpi_id ? String(mapping.kpi_id) : null,
      kpi_record_id: mapping.kpi_record_id ? String(mapping.kpi_record_id) : null,
      reporting_period_id: mapping.reporting_period_id ? String(mapping.reporting_period_id) : null,
      extracted_value: mapping.extracted_value,
      extracted_unit: mapping.extracted_unit,
      remarks: mapping.remarks,
    },
  });

  return mapping.toJSON();
}

async function manualAssignDocuments(actor, { document_ids, kpi_record_id, extracted_value, extracted_unit, remarks }) {
  const { rec, period } = await assertRecordModifiable(actor, kpi_record_id);
  const kpi = await Kpi.findById(rec.kpi_id).lean();
  const created = [];

  for (const docId of document_ids) {
    const doc = await EvidenceDocument.findOne({
      _id: docId,
      organization_id: actor.organization_id,
      is_active: true,
    });
    if (!doc) continue;

    let mapping = await EvidenceMapping.findOne({
      document_id: doc._id,
      kpi_record_id: rec._id,
      is_active: true,
    });

    if (mapping) {
      if (mapping.mapping_status !== MAPPING_STATUS.CONFIRMED) {
        mapping.mapping_method = 'manual';
        mapping.mapping_status = MAPPING_STATUS.SUGGESTED;
        mapping.confidence_score = 1;
        mapping.explanation = `Manually assigned to ${kpi.kpi_code}`;
        if (extracted_value !== undefined) mapping.extracted_value = extracted_value;
        if (extracted_unit !== undefined) mapping.extracted_unit = extracted_unit;
        if (remarks !== undefined) mapping.remarks = remarks;
        await mapping.save();
      }
    } else {
      mapping = await EvidenceMapping.create({
        organization_id: actor.organization_id,
        document_id: doc._id,
        kpi_id: rec.kpi_id,
        kpi_record_id: rec._id,
        reporting_period_id: period._id,
        mapping_method: 'manual',
        confidence_score: 1,
        explanation: `Manually assigned to ${kpi.kpi_code}`,
        mapping_status: MAPPING_STATUS.SUGGESTED,
        extracted_value: extracted_value !== undefined ? extracted_value : doc.extracted_data?.measurement_value ?? null,
        extracted_unit: extracted_unit !== undefined ? extracted_unit : doc.extracted_data?.unit ?? kpi.unit_of_measurement,
        remarks: remarks || '',
        is_primary: true,
      });
    }

    doc.mapping_status =
      mapping.mapping_status === MAPPING_STATUS.CONFIRMED ? MAPPING_STATUS.CONFIRMED : MAPPING_STATUS.SUGGESTED;
    doc.reporting_period_id = period._id;
    await doc.save();

    await audit.log({
      user_id: actor.id,
      organization_id: actor.organization_id,
      entity_name: 'evidence_mapping',
      record_id: mapping._id,
      action_name: 'MODIFY_MAPPING',
      updated_value: { document_id: String(doc._id), kpi_record_id: String(rec._id), method: 'manual' },
    });

    created.push(mapping.toJSON());
  }

  return { assigned_count: created.length, mappings: created };
}

/**
 * Confirm a mapping and attach the existing stored file to the KPI record's
 * Evidence collection WITHOUT duplicating storage or auto-approving values.
 */
async function confirmMapping(actor, mappingId, body = {}) {
  return withTransaction(async (session) => {
    const mapping = await EvidenceMapping.findOne({
      _id: mappingId,
      organization_id: actor.organization_id,
      is_active: true,
    }).session(session);
    if (!mapping) throw ApiError.notFound('Evidence mapping not found');

    // Idempotent: if already confirmed and attached, return cleanly
    if (mapping.mapping_status === MAPPING_STATUS.CONFIRMED && mapping.evidence_id) {
      return { mapping: mapping.toJSON(), evidence_id: String(mapping.evidence_id), idempotent: true };
    }

    const doc = await EvidenceDocument.findOne({
      _id: mapping.document_id,
      organization_id: actor.organization_id,
      is_active: true,
    }).session(session);
    if (!doc) throw ApiError.notFound('Evidence document not found');

    const targetRecordId = body.kpi_record_id || mapping.kpi_record_id;
    if (!targetRecordId) {
      throw ApiError.unprocessable('VALIDATION_ERROR', 'Assign a KPI record before confirming this mapping');
    }

    const { rec, period } = await assertRecordModifiable(actor, targetRecordId, session);

    // Prevent duplicate active evidence file hash on the same KPI record
    let ev = await Evidence.findOne({
      kpi_record_id: rec._id,
      file_hash: doc.file_hash,
      is_active: true,
    }).session(session);

    if (!ev) {
      const activeCount = await Evidence.countDocuments({ kpi_record_id: rec._id, is_active: true }).session(session);
      if (activeCount >= env.MAX_FILES_PER_RECORD) {
        throw ApiError.unprocessable(
          'VALIDATION_ERROR',
          `This KPI record already has the maximum of ${env.MAX_FILES_PER_RECORD} evidence files`,
        );
      }

      const [createdEv] = await Evidence.create(
        [
          {
            kpi_record_id: rec._id,
            uploaded_by_user_id: actor._id,
            file_name: doc.file_name,
            file_url: doc.storage_key, // Reuse stored file without duplicating
            file_hash: doc.file_hash,
            mime_type: doc.mime_type,
            file_size_bytes: doc.file_size_bytes,
            evidence_document_id: doc._id,
            evidence_mapping_id: mapping._id,
            source: 'bulk',
          },
        ],
        { session },
      );
      ev = createdEv;

      await audit.log({
        session,
        user_id: actor.id,
        organization_id: actor.organization_id,
        entity_name: 'evidence',
        record_id: ev._id,
        action_name: 'ATTACH_EVIDENCE',
        updated_value: {
          kpi_record_id: String(rec._id),
          evidence_document_id: String(doc._id),
          file_name: doc.file_name,
          source: 'bulk',
        },
      });
    }

    const prevStatus = mapping.mapping_status;
    mapping.kpi_id = rec.kpi_id;
    mapping.kpi_record_id = rec._id;
    mapping.reporting_period_id = period._id;
    mapping.mapping_status = MAPPING_STATUS.CONFIRMED;
    mapping.evidence_id = ev._id;
    mapping.confirmed_by_user_id = actor._id;
    mapping.confirmed_at = new Date();
    if (body.extracted_value !== undefined) mapping.extracted_value = body.extracted_value;
    if (body.extracted_unit !== undefined) mapping.extracted_unit = body.extracted_unit;
    if (body.remarks !== undefined) mapping.remarks = body.remarks;
    await mapping.save({ session });

    doc.mapping_status = MAPPING_STATUS.CONFIRMED;
    doc.reporting_period_id = period._id;
    await doc.save({ session });

    await audit.log({
      session,
      user_id: actor.id,
      organization_id: actor.organization_id,
      entity_name: 'evidence_mapping',
      record_id: mapping._id,
      action_name: 'CONFIRM_MAPPING',
      previous_value: { mapping_status: prevStatus },
      updated_value: {
        mapping_status: MAPPING_STATUS.CONFIRMED,
        kpi_record_id: String(rec._id),
        evidence_id: String(ev._id),
        suggested_value: mapping.extracted_value,
      },
    });

    await refreshBatchStats(doc.batch_id);
    return { mapping: mapping.toJSON(), evidence_id: String(ev._id), idempotent: false };
  });
}

async function bulkConfirmMappings(actor, { mapping_ids }) {
  const confirmed = [];
  const failed = [];
  for (const id of mapping_ids) {
    try {
      const res = await confirmMapping(actor, id);
      confirmed.push({ id, evidence_id: res.evidence_id, idempotent: res.idempotent });
    } catch (err) {
      failed.push({ id, code: err.code || 'ERROR', message: err.message });
    }
  }
  return { confirmed, failed };
}

async function rejectMapping(actor, mappingId, { reason = '' } = {}) {
  const mapping = await EvidenceMapping.findOne({
    _id: mappingId,
    organization_id: actor.organization_id,
    is_active: true,
  });
  if (!mapping) throw ApiError.notFound('Evidence mapping not found');
  if (mapping.mapping_status === MAPPING_STATUS.CONFIRMED) {
    throw ApiError.conflict('MAPPING_LOCKED', 'Confirmed mappings cannot be rejected');
  }
  if (!isAdmin(actor) && mapping.kpi_record_id) {
    const rec = await KpiRecord.findById(mapping.kpi_record_id).lean();
    if (rec && String(rec.data_owner_user_id) !== String(actor.id)) {
      throw ApiError.forbidden('FORBIDDEN', 'You can only reject mappings for your assigned KPI records');
    }
  }

  const prevStatus = mapping.mapping_status;
  mapping.mapping_status = MAPPING_STATUS.REJECTED;
  mapping.rejected_by_user_id = actor._id;
  mapping.rejected_at = new Date();
  mapping.rejection_reason = reason;
  await mapping.save();

  // If no other active suggested/confirmed mapping remains for the document, mark document rejected
  const remaining = await EvidenceMapping.countDocuments({
    document_id: mapping.document_id,
    is_active: true,
    mapping_status: { $in: [MAPPING_STATUS.CONFIRMED, MAPPING_STATUS.SUGGESTED, MAPPING_STATUS.REVIEW_REQUIRED] },
  });
  if (remaining === 0) {
    await EvidenceDocument.findByIdAndUpdate(mapping.document_id, {
      $set: { mapping_status: MAPPING_STATUS.REJECTED },
    });
  }

  await audit.log({
    user_id: actor.id,
    organization_id: actor.organization_id,
    entity_name: 'evidence_mapping',
    record_id: mapping._id,
    action_name: 'REJECT_MAPPING',
    previous_value: { mapping_status: prevStatus },
    updated_value: { mapping_status: MAPPING_STATUS.REJECTED, reason },
  });

  return mapping.toJSON();
}

async function removeDocument(actor, documentId) {
  const doc = await EvidenceDocument.findOne({
    _id: documentId,
    organization_id: actor.organization_id,
    is_active: true,
  });
  if (!doc) throw ApiError.notFound('Evidence document not found');
  if (!isAdmin(actor) && String(doc.uploaded_by_user_id) !== String(actor.id)) {
    throw ApiError.forbidden('FORBIDDEN', 'Only the uploader or an Admin can remove this document');
  }
  const hasConfirmed = await EvidenceMapping.exists({
    document_id: doc._id,
    mapping_status: MAPPING_STATUS.CONFIRMED,
    is_active: true,
  });
  if (hasConfirmed) {
    throw ApiError.conflict('IN_USE', 'This document has confirmed KPI record mappings and cannot be removed');
  }

  doc.is_active = false;
  await doc.save();
  await EvidenceMapping.updateMany({ document_id: doc._id }, { $set: { is_active: false } });
  await refreshBatchStats(doc.batch_id);

  await audit.log({
    user_id: actor.id,
    organization_id: actor.organization_id,
    entity_name: 'evidence_document',
    record_id: doc._id,
    action_name: 'REMOVE_EVIDENCE',
    previous_value: { is_active: true, file_name: doc.file_name },
    updated_value: { is_active: false },
  });
}

async function bulkRemoveDocuments(actor, { document_ids }) {
  const removed = [];
  const failed = [];
  for (const id of document_ids) {
    try {
      await removeDocument(actor, id);
      removed.push(id);
    } catch (err) {
      failed.push({ id, code: err.code || 'ERROR', message: err.message });
    }
  }
  return { removed, failed };
}

// ---------------------------------------------------------------------------
// Template-Based Mapping (Download + Upload & Row-Level Validation)
// ---------------------------------------------------------------------------

async function downloadMappingTemplate(actor, { format = 'xlsx', batch_id } = {}) {
  const [kpis, periods, depts, batchDocs] = await Promise.all([
    Kpi.find({ organization_id: actor.organization_id, is_active: true }).sort({ kpi_code: 1 }).lean(),
    ReportingPeriod.find({ organization_id: actor.organization_id }).sort({ period_start_date: -1 }).lean(),
    Department.find({ organization_id: actor.organization_id, is_active: true }).sort({ department_code: 1 }).lean(),
    batch_id
      ? EvidenceDocument.find({ batch_id, organization_id: actor.organization_id, is_active: true }).lean()
      : [],
  ]);

  const headers = [
    'Evidence File Name',
    'KPI Code',
    'Reporting Period',
    'Department',
    'Actual Value',
    'Unit',
    'Remarks',
  ];

  const sampleRows = batchDocs.length
    ? batchDocs.map((d) => [
        d.file_name,
        '',
        periods[0]?.period_name || '',
        depts[0]?.department_name || '',
        d.extracted_data?.measurement_value ?? '',
        d.extracted_data?.unit || '',
        '',
      ])
    : [
        [
          'electricity_bill_jan2026.pdf',
          kpis[0]?.kpi_code || 'ENV-01',
          periods[0]?.period_name || 'FY2026 Q1',
          depts[0]?.department_name || 'Operations & Facilities',
          '12500',
          kpis[0]?.unit_of_measurement || 'kWh',
          'Sample row — replace with your uploaded filenames',
        ],
      ];

  if (format === 'csv') {
    const lines = [headers, ...sampleRows]
      .map((row) =>
        row
          .map((cell) => {
            const s = String(cell ?? '');
            return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
          })
          .join(','),
      )
      .join('\r\n');
    return {
      buffer: Buffer.from(lines, 'utf8'),
      contentType: 'text/csv; charset=utf-8',
      filename: 'evidence_mapping_template.csv',
    };
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Mappings');
  ws.addRow(headers);
  ws.getRow(1).font = { bold: true };
  for (const r of sampleRows) ws.addRow(r);
  ws.columns.forEach((col) => {
    col.width = 24;
  });

  const ref = wb.addWorksheet('Reference');
  ref.addRow(['KPI Code', 'KPI Name', 'Unit', 'Period Name', 'Period Status', 'Department']);
  ref.getRow(1).font = { bold: true };
  const maxLen = Math.max(kpis.length, periods.length, depts.length);
  for (let i = 0; i < maxLen; i += 1) {
    ref.addRow([
      kpis[i]?.kpi_code || '',
      kpis[i]?.kpi_name || '',
      kpis[i]?.unit_of_measurement || '',
      periods[i]?.period_name || '',
      periods[i]?.period_status || '',
      depts[i]?.department_name || '',
    ]);
  }

  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  return {
    buffer,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: 'evidence_mapping_template.xlsx',
  };
}

async function parseTemplateRows(file) {
  const isCsv = file.mimetype === 'text/csv' || /\.csv$/i.test(file.originalname || '');
  const rawRows = [];

  if (isCsv) {
    await new Promise((resolve, reject) => {
      Readable.from(file.buffer)
        .pipe(csv.parse({ headers: true, ignoreEmpty: true, trim: true }))
        .on('error', reject)
        .on('data', (row) => rawRows.push(row))
        .on('end', resolve);
    });
  } else {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.buffer);
    const ws = wb.getWorksheet('Mappings') || wb.worksheets[0];
    if (!ws) throw ApiError.badRequest('VALIDATION_ERROR', 'Workbook has no worksheet');
    const headerRow = ws.getRow(1).values.slice(1).map((h) => String(h || '').trim());
    ws.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const obj = {};
      headerRow.forEach((h, idx) => {
        const val = row.getCell(idx + 1).value;
        obj[h] = val == null ? '' : typeof val === 'object' && val.text ? val.text : String(val).trim();
      });
      if (Object.values(obj).some((v) => v !== '')) rawRows.push(obj);
    });
  }
  return rawRows;
}

async function uploadMappingTemplate(actor, batchId, file) {
  if (!file || !file.buffer || !file.buffer.length) {
    throw ApiError.badRequest('VALIDATION_ERROR', 'Attach a CSV or XLSX mapping template in "template"');
  }

  const batch = await EvidenceBatch.findOne({
    _id: batchId,
    organization_id: actor.organization_id,
  });
  if (!batch) throw ApiError.notFound('Evidence batch not found');

  const rows = await parseTemplateRows(file);
  if (!rows.length) {
    throw ApiError.badRequest('VALIDATION_ERROR', 'Mapping template contains no data rows');
  }

  const [kpis, periods, docs] = await Promise.all([
    Kpi.find({ organization_id: actor.organization_id, is_active: true }).lean(),
    ReportingPeriod.find({ organization_id: actor.organization_id }).lean(),
    EvidenceDocument.find({ batch_id: batch._id, organization_id: actor.organization_id, is_active: true }),
  ]);

  const kpiByCode = new Map(kpis.map((k) => [String(k.kpi_code).toUpperCase(), k]));
  const periodByName = new Map(periods.map((p) => [String(p.period_name).toLowerCase(), p]));
  const docByName = new Map(docs.map((d) => [String(d.file_name).toLowerCase(), d]));

  const valid_rows = [];
  const error_rows = [];

  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const rowNum = i + 2;
    const fileName = String(r['Evidence File Name'] || r.file_name || '').trim();
    const kpiCode = String(r['KPI Code'] || r.kpi_code || '').trim().toUpperCase();
    const periodName = String(r['Reporting Period'] || r.reporting_period || '').trim();
    const actualValRaw = String(r['Actual Value'] ?? r.actual_value ?? '').trim();
    const unit = String(r.Unit || r.unit || '').trim();
    const remarks = String(r.Remarks || r.remarks || '').trim();

    const errs = [];
    const doc = fileName ? docByName.get(fileName.toLowerCase()) : null;
    if (!doc) errs.push(`Evidence file "${fileName || '(blank)'}" not found in batch ${batch.batch_code}`);

    const kpi = kpiCode ? kpiByCode.get(kpiCode) : null;
    if (!kpi) errs.push(`Invalid KPI code "${kpiCode || '(blank)'}"`);

    const period = periodName
      ? periodByName.get(periodName.toLowerCase())
      : periods.find((p) => String(p._id) === String(batch.reporting_period_id));
    if (!period) errs.push(`Reporting period "${periodName}" not found`);
    else if (period.period_status === PERIOD_STATUS.CLOSED) {
      errs.push(`Reporting period "${period.period_name}" is closed`);
    }

    if (kpi && unit && !unitsCompatible(unit, kpi.unit_of_measurement)) {
      errs.push(`Unit "${unit}" is incompatible with KPI unit "${kpi.unit_of_measurement}"`);
    }

    let parsedValue = null;
    if (actualValRaw !== '') {
      const n = Number(actualValRaw.replace(/,/g, ''));
      if (!Number.isFinite(n) || n < 0) errs.push(`Invalid numeric Actual Value "${actualValRaw}"`);
      else parsedValue = n;
    }

    let rec = null;
    if (kpi && period) {
      rec = await KpiRecord.findOne({
        organization_id: actor.organization_id,
        kpi_id: kpi._id,
        reporting_period_id: period._id,
      }).lean();
      if (!rec) errs.push(`No KPI record exists for ${kpi.kpi_code} in "${period.period_name}"`);
      else if (!isAdmin(actor) && String(rec.data_owner_user_id) !== String(actor.id)) {
        errs.push(`Not authorised to map evidence to ${kpi.kpi_code}`);
      } else if (![RECORD_STATUS.IN_PROGRESS, RECORD_STATUS.REJECTED].includes(rec.submission_status)) {
        errs.push(`KPI record for ${kpi.kpi_code} is ${rec.submission_status} and locked`);
      }
    }

    if (errs.length) {
      error_rows.push({ row: rowNum, file_name: fileName, kpi_code: kpiCode, errors: errs });
      continue;
    }

    // Create/update template mapping
    await EvidenceMapping.findOneAndUpdate(
      { document_id: doc._id, kpi_record_id: rec._id, is_active: true },
      {
        $set: {
          organization_id: actor.organization_id,
          kpi_id: kpi._id,
          reporting_period_id: period._id,
          mapping_method: 'template',
          confidence_score: 1,
          explanation: `Mapped via uploaded template "${sanitizeFileName(file.originalname)}"`,
          mapping_status: MAPPING_STATUS.SUGGESTED,
          extracted_value: parsedValue !== null ? parsedValue : doc.extracted_data?.measurement_value ?? null,
          extracted_unit: unit || doc.extracted_data?.unit || kpi.unit_of_measurement,
          remarks,
          is_primary: true,
        },
      },
      { upsert: true, new: true },
    );

    doc.mapping_status = MAPPING_STATUS.SUGGESTED;
    doc.reporting_period_id = period._id;
    await doc.save();

    valid_rows.push({ row: rowNum, file_name: fileName, kpi_code: kpi.kpi_code, period: period.period_name });
  }

  batch.template_file_name = sanitizeFileName(file.originalname);
  await batch.save();
  await refreshBatchStats(batch._id);

  return {
    total_rows: rows.length,
    valid_count: valid_rows.length,
    error_count: error_rows.length,
    valid_rows,
    error_rows,
  };
}

// ---------------------------------------------------------------------------
// Evidence Repository & Analytics
// ---------------------------------------------------------------------------

async function listRepository(actor, query = {}) {
  const result = await listMappings(actor, query);
  // Repository shows each document with its linked KPI records cleanly
  const data = result.data.map((d) => ({
    ...d,
    linked_records: d.mappings
      .filter((m) => m.kpi_record)
      .map((m) => ({
        mapping_id: m.id,
        kpi_record_id: m.kpi_record.id,
        kpi_code: m.kpi?.kpi_code,
        kpi_name: m.kpi?.kpi_name,
        submission_status: m.kpi_record.submission_status,
        mapping_status: m.mapping_status,
      })),
  }));
  return { data, meta: result.meta };
}

async function getAnalytics(actor, query = {}) {
  const filter = { organization_id: oid(actor.organization_id), is_active: true };
  if (query.reporting_period_id) filter.reporting_period_id = oid(query.reporting_period_id);
  if (query.department_id) filter.department_id = oid(query.department_id);
  if (query.document_type) filter.document_type = query.document_type;
  if (query.mapping_status) filter.mapping_status = query.mapping_status;
  if (!isAdmin(actor) && !hasRole(actor, ROLES.APPROVER) && !isViewerOnly(actor)) {
    filter.uploaded_by_user_id = actor._id;
  }

  const docs = await EvidenceDocument.find(filter).select('mapping_status _id').lean();
  const total_documents = docs.length;
  const confirmed_mappings = docs.filter((d) => d.mapping_status === MAPPING_STATUS.CONFIRMED).length;
  const pending_review = docs.filter((d) =>
    [MAPPING_STATUS.SUGGESTED, MAPPING_STATUS.REVIEW_REQUIRED].includes(d.mapping_status),
  ).length;
  const unmapped_documents = docs.filter((d) => d.mapping_status === MAPPING_STATUS.UNMAPPED).length;
  const failed_processing = docs.filter((d) => d.mapping_status === MAPPING_STATUS.FAILED).length;
  const duplicate_documents = docs.filter((d) => d.mapping_status === MAPPING_STATUS.DUPLICATE).length;
  const successfully_mapped = confirmed_mappings + pending_review;

  // Coverage by ESG pillar
  const pillars = await EsgPillar.find({ is_active: true }).sort({ pillar_code: 1 }).lean();
  const kpis = await Kpi.find({ organization_id: actor.organization_id, is_active: true }).select('_id esg_pillar_id').lean();
  const kpiIdsByPillar = new Map();
  for (const k of kpis) {
    const pKey = String(k.esg_pillar_id);
    if (!kpiIdsByPillar.has(pKey)) kpiIdsByPillar.set(pKey, new Set());
    kpiIdsByPillar.get(pKey).add(String(k._id));
  }

  const confirmedMappings = await EvidenceMapping.find({
    organization_id: actor.organization_id,
    is_active: true,
    mapping_status: MAPPING_STATUS.CONFIRMED,
    ...(query.reporting_period_id ? { reporting_period_id: oid(query.reporting_period_id) } : {}),
  })
    .select('kpi_id')
    .lean();
  const coveredKpiIds = new Set(confirmedMappings.map((m) => String(m.kpi_id)));

  const coverage_by_pillar = pillars.map((p) => {
    const set = kpiIdsByPillar.get(String(p._id)) || new Set();
    const totalKpis = set.size;
    let covered = 0;
    for (const id of set) {
      if (coveredKpiIds.has(id)) covered += 1;
    }
    return {
      pillar_code: p.pillar_code,
      pillar_name: p.pillar_name,
      total_kpis: totalKpis,
      covered_kpis: covered,
      coverage_pct: totalKpis > 0 ? Math.round((covered / totalKpis) * 100) : 0,
    };
  });

  return {
    total_documents,
    successfully_mapped,
    pending_review,
    unmapped_documents,
    failed_processing,
    confirmed_mappings,
    duplicate_documents,
    coverage_by_pillar,
  };
}

module.exports = {
  createBatch,
  listBatches,
  getBatch,
  uploadFilesToBatch,
  processDocumentJob,
  retryDocument,
  retryBatchFailures,
  listMappings,
  getDocumentDetail,
  openDocumentDownload,
  updateMapping,
  manualAssignDocuments,
  confirmMapping,
  bulkConfirmMappings,
  rejectMapping,
  removeDocument,
  bulkRemoveDocuments,
  downloadMappingTemplate,
  uploadMappingTemplate,
  listRepository,
  getAnalytics,
};
