'use strict';

const crypto = require('crypto');
const { Readable } = require('stream');
const ExcelJS = require('exceljs');
const csv = require('fast-csv');
const mongoose = require('mongoose');
const {
  ROLES,
  TEMPLATE_STATUS,
  MAPPING_STATUS,
  PERIOD_STATUS,
  RECORD_STATUS,
} = require('../config/constants');
const ApiError = require('../utils/ApiError');
const { parsePagination, buildMeta, searchRegex } = require('../utils/pagination');
const audit = require('./audit.service');
const { unitsCompatible } = require('./kpiMapping.service');
const {
  MappingTemplate,
  MappingTemplateUsage,
  EvidenceBatch,
  EvidenceDocument,
  EvidenceMapping,
  Kpi,
  KpiTemplate,
  KpiRecord,
  EsgPillar,
  ReportingPeriod,
} = require('../models');

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const isSuperAdmin = (actor) => (actor.roles || []).includes(ROLES.SUPER_ADMIN);
const isOrgAdmin = (actor) =>
  isSuperAdmin(actor) ||
  (actor.roles || []).includes(ROLES.ADMIN) ||
  (actor.roles || []).includes(ROLES.ORG_ADMIN);

function generateTemplateCode(name) {
  const prefix = String(name || 'TPL')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 18);
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix || 'TPL'}-${rand}`;
}

function deriveExpectedHeaders(rules = [], explicit = null) {
  if (Array.isArray(explicit) && explicit.length > 0) {
    return [...new Set(explicit.map((h) => String(h).trim()).filter(Boolean))];
  }
  const set = new Set();
  for (const r of rules) {
    if (r.source_column) set.add(String(r.source_column).trim());
  }
  return [...set];
}

function derivePillars(rules = [], explicit = null) {
  if (Array.isArray(explicit) && explicit.length > 0) return [...new Set(explicit)];
  return [...new Set(rules.map((r) => r.pillar_code).filter((p) => ['E', 'S', 'G', 'GEN'].includes(p)))];
}

/** Ensures a user can read a template (Global or matching active organization_id). */
async function loadVisibleTemplate(actor, id) {
  const tpl = await MappingTemplate.findById(id)
    .populate('department_id', 'department_name department_code')
    .populate('created_by_user_id', 'display_name email')
    .populate('approved_by_user_id', 'display_name email')
    .lean();
  if (!tpl) throw ApiError.notFound('Mapping template not found');

  if (tpl.scope === 'Global') return tpl;
  if (isSuperAdmin(actor)) return tpl;
  if (!tpl.organization_id || String(tpl.organization_id) !== String(actor.organization_id)) {
    throw ApiError.notFound('Mapping template not found');
  }
  return tpl;
}

/** Ensures a user can modify a template (Global = Super Admin only, Org/Dept = Org Admin+). */
function assertCanModifyTemplate(actor, tpl) {
  if (tpl.scope === 'Global' && !isSuperAdmin(actor)) {
    throw ApiError.forbidden('FORBIDDEN', 'Only Super Admin may modify global mapping templates');
  }
  if (tpl.scope !== 'Global') {
    if (!isSuperAdmin(actor) && String(tpl.organization_id) !== String(actor.organization_id)) {
      throw ApiError.notFound('Mapping template not found');
    }
    if (!isOrgAdmin(actor)) {
      throw ApiError.forbidden('FORBIDDEN', 'Only Organisation Admin or Super Admin may modify mapping templates');
    }
  }
}

function snapshotOf(tpl, actorId, changeSummary = '') {
  return {
    version: tpl.version,
    template_name: tpl.template_name,
    description: tpl.description,
    document_type: tpl.document_type,
    supported_formats: tpl.supported_formats,
    mapping_rules: tpl.mapping_rules,
    pdf_layout_hints: tpl.pdf_layout_hints,
    change_summary: changeSummary || `Version ${tpl.version}`,
    updated_by_user_id: actorId,
    created_at: new Date(),
  };
}

// ---------------------------------------------------------------------------
// CRUD, Versioning, Duplication, Approval, Archive
// ---------------------------------------------------------------------------

async function listTemplates(actor, query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultSort: '-updated_at' });
  const filter = {};

  if (isSuperAdmin(actor) && !actor.read_only_context) {
    if (query.organization_id) {
      filter.$or = [{ scope: 'Global' }, { organization_id: oid(query.organization_id) }];
    }
  } else {
    filter.$or = [{ scope: 'Global' }, { organization_id: oid(actor.organization_id) }];
  }

  if (query.scope) filter.scope = query.scope;
  if (query.status) filter.status = query.status;
  if (query.document_type) filter.document_type = query.document_type;
  if (query.department_id) filter.department_id = oid(query.department_id);
  if (query.pillar_code) filter.pillar_codes = query.pillar_code;

  const rx = searchRegex(query.q);
  if (rx) {
    filter.$and = [
      ...(filter.$and || []),
      {
        $or: [
          { template_name: rx },
          { template_code: rx },
          { description: rx },
          { 'mapping_rules.kpi_code': rx },
        ],
      },
    ];
  }

  const [rows, total] = await Promise.all([
    MappingTemplate.find(filter)
      .sort({ updated_at: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate('department_id', 'department_name department_code')
      .populate('created_by_user_id', 'display_name')
      .populate('approved_by_user_id', 'display_name')
      .lean(),
    MappingTemplate.countDocuments(filter),
  ]);

  return {
    data: rows.map((t) => ({
      ...t,
      id: String(t._id),
      rules_count: (t.mapping_rules || []).length,
    })),
    meta: buildMeta({ page, limit }, total),
  };
}

async function getTemplate(actor, id) {
  const tpl = await loadVisibleTemplate(actor, id);
  return { ...tpl, id: String(tpl._id) };
}

async function createTemplate(actor, body) {
  const scope = body.scope || 'Organisation';
  if (scope === 'Global' && !isSuperAdmin(actor)) {
    throw ApiError.forbidden('FORBIDDEN', 'Only Super Admin may create global mapping templates');
  }
  const orgId = scope === 'Global' ? null : actor.organization_id;
  const code = (body.template_code || generateTemplateCode(body.template_name)).toUpperCase();

  const dup = await MappingTemplate.findOne({ organization_id: orgId, template_code: code }).lean();
  if (dup) {
    throw ApiError.conflict('DUPLICATE', `Template code "${code}" already exists`);
  }

  const expected_headers = deriveExpectedHeaders(body.mapping_rules, body.expected_headers);
  const pillar_codes = derivePillars(body.mapping_rules, body.pillar_codes);

  const tpl = await MappingTemplate.create({
    template_code: code,
    template_name: body.template_name,
    description: body.description || '',
    scope,
    organization_id: orgId,
    department_id: scope === 'Department' ? body.department_id || null : body.department_id || null,
    pillar_codes,
    document_type: body.document_type || 'Other Supporting Evidence',
    supported_formats: body.supported_formats || ['csv', 'xlsx'],
    expected_headers,
    pdf_layout_hints: body.pdf_layout_hints || [],
    mapping_rules: body.mapping_rules,
    version: 1,
    status: TEMPLATE_STATUS.ACTIVE,
    is_approved: isOrgAdmin(actor),
    created_by_user_id: actor._id,
    approved_by_user_id: isOrgAdmin(actor) ? actor._id : null,
    approved_at: isOrgAdmin(actor) ? new Date() : null,
  });

  tpl.version_history = [snapshotOf(tpl, actor._id, 'Initial version')];
  await tpl.save();

  await audit.log({
    user_id: actor.id,
    organization_id: actor.organization_id,
    entity_name: 'mapping_template',
    record_id: tpl._id,
    action_name: 'TEMPLATE_CREATE',
    updated_value: { template_code: tpl.template_code, template_name: tpl.template_name, scope, version: 1 },
  });

  return tpl.toJSON();
}

async function updateTemplate(actor, id, body) {
  const tpl = await MappingTemplate.findById(id);
  if (!tpl) throw ApiError.notFound('Mapping template not found');
  assertCanModifyTemplate(actor, tpl);

  // Never silently modify an existing approved template — bump version automatically
  const mustVersion = Boolean(body.create_new_version || tpl.is_approved);
  const prev = {
    template_name: tpl.template_name,
    version: tpl.version,
    status: tpl.status,
  };

  if (body.template_name !== undefined) tpl.template_name = body.template_name;
  if (body.description !== undefined) tpl.description = body.description;
  if (body.department_id !== undefined) tpl.department_id = body.department_id;
  if (body.document_type !== undefined) tpl.document_type = body.document_type;
  if (body.supported_formats !== undefined) tpl.supported_formats = body.supported_formats;
  if (body.pdf_layout_hints !== undefined) tpl.pdf_layout_hints = body.pdf_layout_hints;
  if (body.mapping_rules !== undefined) {
    tpl.mapping_rules = body.mapping_rules;
    tpl.expected_headers = deriveExpectedHeaders(body.mapping_rules, body.expected_headers);
    tpl.pillar_codes = derivePillars(body.mapping_rules, body.pillar_codes);
  } else if (body.expected_headers !== undefined) {
    tpl.expected_headers = body.expected_headers;
  }

  if (mustVersion) {
    tpl.version += 1;
    tpl.version_history.push(
      snapshotOf(tpl, actor._id, body.change_summary || `Updated to version ${tpl.version}`),
    );
  }

  await tpl.save();

  await audit.log({
    user_id: actor.id,
    organization_id: actor.organization_id,
    entity_name: 'mapping_template',
    record_id: tpl._id,
    action_name: mustVersion ? 'TEMPLATE_VERSION' : 'TEMPLATE_UPDATE',
    previous_value: prev,
    updated_value: { template_name: tpl.template_name, version: tpl.version, change_summary: body.change_summary },
  });

  return tpl.toJSON();
}

async function duplicateTemplate(actor, id) {
  const source = await loadVisibleTemplate(actor, id);
  const scope = source.scope === 'Global' && !isSuperAdmin(actor) ? 'Organisation' : source.scope;
  const orgId = scope === 'Global' ? null : actor.organization_id;

  const copy = await MappingTemplate.create({
    template_code: generateTemplateCode(`${source.template_name}-COPY`),
    template_name: `${source.template_name} (Copy)`,
    description: source.description,
    scope,
    organization_id: orgId,
    department_id: scope === 'Department' ? source.department_id?._id || null : null,
    pillar_codes: source.pillar_codes || [],
    document_type: source.document_type,
    supported_formats: source.supported_formats || ['csv', 'xlsx'],
    expected_headers: source.expected_headers || [],
    pdf_layout_hints: source.pdf_layout_hints || [],
    mapping_rules: source.mapping_rules || [],
    version: 1,
    parent_template_id: source._id,
    status: TEMPLATE_STATUS.ACTIVE,
    is_approved: false,
    created_by_user_id: actor._id,
  });

  copy.version_history = [snapshotOf(copy, actor._id, `Duplicated from ${source.template_code} v${source.version}`)];
  await copy.save();

  await audit.log({
    user_id: actor.id,
    organization_id: actor.organization_id,
    entity_name: 'mapping_template',
    record_id: copy._id,
    action_name: 'TEMPLATE_CREATE',
    updated_value: { duplicated_from: String(source._id), template_code: copy.template_code },
  });

  return copy.toJSON();
}

async function setTemplateStatus(actor, id, status) {
  const tpl = await MappingTemplate.findById(id);
  if (!tpl) throw ApiError.notFound('Mapping template not found');
  assertCanModifyTemplate(actor, tpl);

  const prev = tpl.status;
  tpl.status = status;
  await tpl.save();

  await audit.log({
    user_id: actor.id,
    organization_id: actor.organization_id,
    entity_name: 'mapping_template',
    record_id: tpl._id,
    action_name: status === TEMPLATE_STATUS.ARCHIVED ? 'TEMPLATE_ARCHIVE' : 'TEMPLATE_UPDATE',
    previous_value: { status: prev },
    updated_value: { status },
  });

  return tpl.toJSON();
}

async function approveTemplate(actor, id) {
  const tpl = await MappingTemplate.findById(id);
  if (!tpl) throw ApiError.notFound('Mapping template not found');
  assertCanModifyTemplate(actor, tpl);

  tpl.is_approved = true;
  tpl.status = TEMPLATE_STATUS.ACTIVE;
  tpl.approved_by_user_id = actor._id;
  tpl.approved_at = new Date();
  await tpl.save();

  await audit.log({
    user_id: actor.id,
    organization_id: actor.organization_id,
    entity_name: 'mapping_template',
    record_id: tpl._id,
    action_name: 'TEMPLATE_APPROVE',
    updated_value: { version: tpl.version, is_approved: true },
  });

  return tpl.toJSON();
}

async function listTemplateUsage(actor, templateId, query = {}) {
  await loadVisibleTemplate(actor, templateId);
  const { page, limit, skip } = parsePagination(query, { defaultSort: '-used_at' });
  const filter = { template_id: oid(templateId) };
  if (!isSuperAdmin(actor)) {
    filter.organization_id = oid(actor.organization_id);
  }

  const [rows, total] = await Promise.all([
    MappingTemplateUsage.find(filter)
      .sort({ used_at: -1 })
      .skip(skip)
      .limit(limit)
      .populate('batch_id', 'batch_code status')
      .populate('user_id', 'display_name email')
      .populate('organization_id', 'organization_name organization_code')
      .lean(),
    MappingTemplateUsage.countDocuments(filter),
  ]);

  return { data: rows, meta: buildMeta({ page, limit }, total) };
}

// ---------------------------------------------------------------------------
// Save Reviewed Mapping as Reusable Template (or New Version)
// ---------------------------------------------------------------------------

async function saveFromMapping(actor, body) {
  const mapping = await EvidenceMapping.findOne({
    _id: body.mapping_id,
    organization_id: actor.organization_id,
    is_active: true,
  })
    .populate('document_id')
    .populate('kpi_id')
    .lean();

  if (!mapping) throw ApiError.notFound('Evidence mapping not found');
  if (!mapping.kpi_id) throw ApiError.unprocessable('VALIDATION_ERROR', 'Mapping has no KPI assigned');

  const doc = mapping.document_id;
  const kpi = mapping.kpi_id;
  const pillar = await EsgPillar.findById(kpi.esg_pillar_id).lean();

  // Never store extracted values as reusable rules!
  const rule = {
    source_column: body.source_column || doc?.extracted_data?.unit || kpi.kpi_name,
    aliases: body.aliases || [],
    kpi_id: kpi._id,
    kpi_code: kpi.kpi_code,
    pillar_code: pillar?.pillar_code || '',
    data_type: kpi.unit_of_measurement === '%' ? 'percentage' : 'number',
    unit: kpi.unit_of_measurement,
    extraction_rule: doc?.extracted_data?.extraction_method || '',
    validation_rule: { required: false, min: 0, max: kpi.unit_of_measurement === '%' ? 100 : null, regex: '' },
    remarks_template: '',
  };

  if (body.mode === 'new_version' && body.existing_template_id) {
    const existing = await MappingTemplate.findById(body.existing_template_id);
    if (!existing) throw ApiError.notFound('Existing mapping template not found');
    assertCanModifyTemplate(actor, existing);

    existing.mapping_rules.push(rule);
    existing.expected_headers = deriveExpectedHeaders(existing.mapping_rules);
    existing.pillar_codes = derivePillars(existing.mapping_rules);
    existing.version += 1;
    existing.version_history.push(snapshotOf(existing, actor._id, body.change_summary || `Added rule for ${kpi.kpi_code}`));
    await existing.save();

    await audit.log({
      user_id: actor.id,
      organization_id: actor.organization_id,
      entity_name: 'mapping_template',
      record_id: existing._id,
      action_name: 'TEMPLATE_VERSION',
      updated_value: { version: existing.version, added_kpi: kpi.kpi_code },
    });

    return existing.toJSON();
  }

  return createTemplate(actor, {
    template_name: body.template_name || `${doc?.document_type || 'ESG Evidence'} → ${kpi.kpi_code}`,
    description: body.description || `Reusable mapping template created from ${kpi.kpi_code}`,
    scope: body.scope === 'Global' && isSuperAdmin(actor) ? 'Global' : 'Organisation',
    document_type: doc?.document_type || 'Other Supporting Evidence',
    supported_formats: ['csv', 'xlsx', 'pdf'],
    mapping_rules: [rule],
  });
}

// ---------------------------------------------------------------------------
// Import CSV/XLSX Mapping Template into Saved Library
// ---------------------------------------------------------------------------

async function parseUploadedTemplateFile(file) {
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

async function importTemplateFile(actor, file, meta = {}) {
  if (!file || !file.buffer || !file.buffer.length) {
    throw ApiError.badRequest('VALIDATION_ERROR', 'Attach a CSV or XLSX file in "template"');
  }

  const rows = await parseUploadedTemplateFile(file);
  if (!rows.length) {
    throw ApiError.badRequest('VALIDATION_ERROR', 'Uploaded template file has no rows');
  }

  const kpis = await Kpi.find({ organization_id: actor.organization_id, is_active: true }).lean();
  const pillars = await EsgPillar.find({}).lean();
  const pillarById = new Map(pillars.map((p) => [String(p._id), p.pillar_code]));
  const kpiByCode = new Map(kpis.map((k) => [String(k.kpi_code).toUpperCase(), k]));

  const rules = [];
  for (const r of rows) {
    const kpiCode = String(r['KPI Code'] || r.kpi_code || '').trim().toUpperCase();
    const sourceCol = String(r['Source Column'] || r['Evidence File Name'] || r.source_column || kpiCode).trim();
    if (!sourceCol || !kpiCode) continue;
    const kpi = kpiByCode.get(kpiCode);
    rules.push({
      source_column: sourceCol,
      aliases: String(r.Aliases || r.aliases || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      kpi_id: kpi ? kpi._id : null,
      kpi_code: kpiCode,
      pillar_code: kpi ? pillarById.get(String(kpi.esg_pillar_id)) || '' : '',
      data_type: kpi?.unit_of_measurement === '%' ? 'percentage' : 'number',
      unit: String(r.Unit || r.unit || kpi?.unit_of_measurement || '').trim(),
      extraction_rule: String(r['Extraction Rule'] || r.extraction_rule || '').trim(),
      remarks_template: String(r.Remarks || r.remarks || '').trim(),
    });
  }

  if (!rules.length) {
    throw ApiError.badRequest('VALIDATION_ERROR', 'No valid mapping rules found in template file');
  }

  return createTemplate(actor, {
    template_name: meta.template_name || file.originalname.replace(/\.(csv|xlsx)$/i, ''),
    description: meta.description || `Imported from ${file.originalname}`,
    scope: meta.scope || 'Organisation',
    document_type: meta.document_type || 'Other Supporting Evidence',
    supported_formats: ['csv', 'xlsx', 'pdf'],
    mapping_rules: rules,
  });
}

// ---------------------------------------------------------------------------
// Auto-Recommend Templates
// ---------------------------------------------------------------------------

async function recommendTemplates(actor, body = {}) {
  const filter = {
    status: TEMPLATE_STATUS.ACTIVE,
    $or: [{ scope: 'Global' }, { organization_id: oid(actor.organization_id) }],
  };

  let docs = [];
  if (body.batch_id) {
    docs = await EvidenceDocument.find({
      batch_id: body.batch_id,
      organization_id: actor.organization_id,
      is_active: true,
    }).lean();
  }

  const candidates = await MappingTemplate.find(filter).lean();
  const headersLower = new Set(
    (body.headers || []).map((h) => String(h).trim().toLowerCase()).filter(Boolean),
  );
  const docTypes = new Set(
    [body.document_type, ...docs.map((d) => d.document_type)].filter(Boolean),
  );
  const namesText = [...(body.file_names || []), ...docs.map((d) => d.file_name)].join(' ').toLowerCase();

  const scored = candidates.map((tpl) => {
    let score = 0;
    const reasons = [];

    if (docTypes.has(tpl.document_type)) {
      score += 0.4;
      reasons.push(`Matches document type "${tpl.document_type}"`);
    }

    if (body.department_id && tpl.department_id && String(tpl.department_id) === String(body.department_id)) {
      score += 0.15;
      reasons.push('Matches selected department');
    }

    const ruleTokens = (tpl.mapping_rules || []).flatMap((r) => [
      r.source_column,
      ...(r.aliases || []),
      r.kpi_code,
    ]);
    const matchedHeaders = ruleTokens.filter(
      (t) =>
        t &&
        (headersLower.has(String(t).toLowerCase()) ||
          (namesText && namesText.includes(String(t).toLowerCase()))),
    );
    if (matchedHeaders.length > 0) {
      score += Math.min(0.4, matchedHeaders.length * 0.15);
      reasons.push(`Matched columns/keywords: ${[...new Set(matchedHeaders)].slice(0, 4).join(', ')}`);
    }

    if (tpl.usage_count > 0) {
      score += 0.05;
    }

    return {
      id: String(tpl._id),
      template_code: tpl.template_code,
      template_name: tpl.template_name,
      scope: tpl.scope,
      version: tpl.version,
      document_type: tpl.document_type,
      rules_count: (tpl.mapping_rules || []).length,
      confidence_score: Math.min(0.99, Math.round(score * 100) / 100),
      reasons,
      expected_headers: tpl.expected_headers || [],
    };
  });

  return scored.filter((s) => s.confidence_score > 0).sort((a, b) => b.confidence_score - a.confidence_score).slice(0, 5);
}

// ---------------------------------------------------------------------------
// Apply Saved Mapping Template to a Batch (with Global KPI Resolution)
// ---------------------------------------------------------------------------

async function applyTemplateToBatch(actor, templateId, { batch_id, document_ids } = {}) {
  const tpl = await loadVisibleTemplate(actor, templateId);
  if (tpl.status === TEMPLATE_STATUS.ARCHIVED) {
    throw ApiError.conflict('TEMPLATE_ARCHIVED', 'Archived templates cannot be applied to new uploads');
  }

  const batch = await EvidenceBatch.findOne({
    _id: batch_id,
    organization_id: actor.organization_id,
  });
  if (!batch) throw ApiError.notFound('Evidence batch not found');

  const period = await ReportingPeriod.findById(batch.reporting_period_id).lean();
  if (!period || period.period_status === PERIOD_STATUS.CLOSED) {
    throw ApiError.conflict('PERIOD_CLOSED', 'Cannot apply mapping template to a closed reporting period');
  }

  const docFilter = {
    batch_id: batch._id,
    organization_id: actor.organization_id,
    is_active: true,
    ...(Array.isArray(document_ids) && document_ids.length ? { _id: { $in: document_ids.map(oid) } } : {}),
  };
  const docs = await EvidenceDocument.find(docFilter);
  const orgKpis = await Kpi.find({ organization_id: actor.organization_id, is_active: true }).lean();
  const kpiTemplates = await KpiTemplate.find({ is_active: true }).lean();

  const kpiById = new Map(orgKpis.map((k) => [String(k._id), k]));
  const kpiByCode = new Map(orgKpis.map((k) => [String(k.kpi_code).toUpperCase(), k]));
  const tplById = new Map(kpiTemplates.map((t) => [String(t._id), t]));

  const matched_fields = new Set();
  const unmatched_fields = new Set();
  const errors = [];
  let mapped_count = 0;

  for (const rule of tpl.mapping_rules || []) {
    // Resolve KPI within active organisation (supports Global template KPI code/template ref!)
    let targetKpi = null;
    if (rule.kpi_id && kpiById.has(String(rule.kpi_id))) {
      targetKpi = kpiById.get(String(rule.kpi_id));
    } else if (rule.kpi_code && kpiByCode.has(String(rule.kpi_code).toUpperCase())) {
      targetKpi = kpiByCode.get(String(rule.kpi_code).toUpperCase());
    } else if (rule.kpi_template_id && tplById.has(String(rule.kpi_template_id))) {
      const kTpl = tplById.get(String(rule.kpi_template_id));
      targetKpi = kpiByCode.get(String(kTpl.kpi_code).toUpperCase()) || null;
    }

    if (!targetKpi) {
      unmatched_fields.add(rule.source_column);
      errors.push({
        rule: rule.source_column,
        kpi_code: rule.kpi_code || '',
        message: `KPI "${rule.kpi_code || rule.source_column}" could not be resolved in this organisation`,
      });
      continue;
    }

    // Validate unit compatibility
    if (rule.unit && !unitsCompatible(rule.unit, targetKpi.unit_of_measurement)) {
      errors.push({
        rule: rule.source_column,
        kpi_code: targetKpi.kpi_code,
        message: `Template unit "${rule.unit}" is incompatible with KPI unit "${targetKpi.unit_of_measurement}"`,
      });
      continue;
    }

    const rec = await KpiRecord.findOne({
      organization_id: actor.organization_id,
      kpi_id: targetKpi._id,
      reporting_period_id: period._id,
    }).lean();

    if (!rec) {
      errors.push({
        rule: rule.source_column,
        kpi_code: targetKpi.kpi_code,
        message: `No KPI record exists for ${targetKpi.kpi_code} in "${period.period_name}"`,
      });
      continue;
    }

    if (![RECORD_STATUS.IN_PROGRESS, RECORD_STATUS.REJECTED].includes(rec.submission_status)) {
      errors.push({
        rule: rule.source_column,
        kpi_code: targetKpi.kpi_code,
        message: `KPI record for ${targetKpi.kpi_code} is ${rec.submission_status} and locked`,
      });
      continue;
    }

    const terms = [rule.source_column, ...(rule.aliases || []), targetKpi.kpi_code].map((t) =>
      String(t || '').toLowerCase(),
    );

    let ruleMatchedDoc = false;
    for (const doc of docs) {
      const text = `${doc.file_name} ${doc.document_type} ${doc.extracted_data?.supporting_text || ''} ${doc.extracted_data?.raw_text_preview || ''}`.toLowerCase();
      const hit = terms.some((term) => term && text.includes(term));
      if (!hit && docs.length > 1) continue;

      ruleMatchedDoc = true;
      matched_fields.add(rule.source_column);

      const extractedVal = doc.extracted_data?.measurement_value ?? null;
      const extractedUnit = doc.extracted_data?.unit || rule.unit || targetKpi.unit_of_measurement;

      const existingMap = await EvidenceMapping.findOne({
        document_id: doc._id,
        kpi_record_id: rec._id,
        is_active: true,
      });

      if (existingMap && existingMap.mapping_status === MAPPING_STATUS.CONFIRMED) {
        // Never overwrite historical confirmed mappings
        continue;
      }

      if (existingMap) {
        existingMap.mapping_method = 'saved_template';
        existingMap.mapping_template_id = tpl._id;
        existingMap.mapping_template_version = tpl.version;
        existingMap.confidence_score = 0.95;
        existingMap.explanation = `Mapped by saved template "${tpl.template_name}" (v${tpl.version})`;
        existingMap.mapping_status = MAPPING_STATUS.SUGGESTED;
        existingMap.extracted_value = extractedVal;
        existingMap.extracted_unit = extractedUnit;
        await existingMap.save();
      } else {
        await EvidenceMapping.create({
          organization_id: actor.organization_id,
          document_id: doc._id,
          kpi_id: targetKpi._id,
          kpi_record_id: rec._id,
          reporting_period_id: period._id,
          mapping_method: 'saved_template',
          mapping_template_id: tpl._id,
          mapping_template_version: tpl.version,
          confidence_score: 0.95,
          explanation: `Mapped by saved template "${tpl.template_name}" (v${tpl.version})`,
          mapping_status: MAPPING_STATUS.SUGGESTED,
          extracted_value: extractedVal,
          extracted_unit: extractedUnit,
          remarks: rule.remarks_template || '',
          is_primary: true,
        });
      }

      if (doc.mapping_status !== MAPPING_STATUS.CONFIRMED) {
        doc.mapping_status = MAPPING_STATUS.SUGGESTED;
        await doc.save();
      }
      mapped_count += 1;
    }

    if (!ruleMatchedDoc) {
      unmatched_fields.add(rule.source_column);
    }
  }

  // Record exact template version used on batch & in MappingTemplateUsage
  batch.mapping_template_id = tpl._id;
  batch.mapping_template_version = tpl.version;
  await batch.save();

  await MappingTemplate.findByIdAndUpdate(tpl._id, {
    $inc: { usage_count: 1 },
    $set: { last_used_at: new Date() },
  });

  const usage = await MappingTemplateUsage.create({
    template_id: tpl._id,
    template_version: tpl.version,
    organization_id: actor.organization_id,
    batch_id: batch._id,
    user_id: actor._id,
    matched_fields: [...matched_fields],
    unmatched_fields: [...unmatched_fields],
    mapped_count,
    error_count: errors.length,
    results_summary: { errors },
  });

  await audit.log({
    user_id: actor.id,
    organization_id: actor.organization_id,
    entity_name: 'mapping_template',
    record_id: tpl._id,
    action_name: 'TEMPLATE_APPLY',
    updated_value: {
      template_version: tpl.version,
      batch_id: String(batch._id),
      mapped_count,
      error_count: errors.length,
    },
  });

  return {
    template_id: String(tpl._id),
    template_name: tpl.template_name,
    template_version: tpl.version,
    mapped_count,
    matched_fields: [...matched_fields],
    unmatched_fields: [...unmatched_fields],
    errors,
    usage_id: String(usage._id),
  };
}

module.exports = {
  listTemplates,
  getTemplate,
  createTemplate,
  updateTemplate,
  duplicateTemplate,
  setTemplateStatus,
  approveTemplate,
  listTemplateUsage,
  saveFromMapping,
  importTemplateFile,
  recommendTemplates,
  applyTemplateToBatch,
};
