'use strict';

const { z } = require('zod');
const { objectId } = require('./common.validator');
const {
  EVIDENCE_DOCUMENT_TYPES,
  TEMPLATE_SCOPES,
  TEMPLATE_STATUS,
  TEMPLATE_DATA_TYPES,
} = require('../config/constants');

const mappingRuleSchema = z.object({
  source_column: z.string().trim().min(1).max(150),
  aliases: z.array(z.string().trim().min(1).max(150)).optional().default([]),
  kpi_id: objectId.nullable().optional(),
  kpi_code: z.string().trim().max(50).optional().default(''),
  kpi_template_id: objectId.nullable().optional(),
  disclosure_codes: z.array(z.string().trim().max(60)).optional().default([]),
  pillar_code: z.enum(['E', 'S', 'G', 'GEN', '']).optional().default(''),
  data_type: z.enum(TEMPLATE_DATA_TYPES).optional().default('number'),
  unit: z.string().trim().max(50).optional().default(''),
  extraction_rule: z.string().trim().max(500).optional().default(''),
  validation_rule: z
    .object({
      required: z.boolean().optional().default(false),
      min: z.number().finite().nullable().optional(),
      max: z.number().finite().nullable().optional(),
      regex: z.string().trim().max(300).optional().default(''),
    })
    .optional(),
  remarks_template: z.string().trim().max(500).optional().default(''),
});

const listTemplatesQuery = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  q: z.string().max(100).optional(),
  scope: z.enum(TEMPLATE_SCOPES).optional(),
  status: z.enum(Object.values(TEMPLATE_STATUS)).optional(),
  document_type: z.enum(EVIDENCE_DOCUMENT_TYPES).optional(),
  department_id: objectId.optional(),
  pillar_code: z.enum(['E', 'S', 'G', 'GEN']).optional(),
  organization_id: objectId.optional(),
});

const createTemplateBody = z.object({
  template_code: z.string().trim().min(2).max(60).optional(),
  template_name: z.string().trim().min(2).max(200),
  description: z.string().trim().max(1000).optional().default(''),
  scope: z.enum(TEMPLATE_SCOPES).optional().default('Organisation'),
  department_id: objectId.nullable().optional(),
  pillar_codes: z.array(z.enum(['E', 'S', 'G', 'GEN'])).optional(),
  document_type: z.enum(EVIDENCE_DOCUMENT_TYPES).optional().default('Other Supporting Evidence'),
  supported_formats: z.array(z.string().trim().toLowerCase()).optional().default(['csv', 'xlsx']),
  expected_headers: z.array(z.string().trim()).optional(),
  pdf_layout_hints: z.array(z.string().trim()).optional().default([]),
  mapping_rules: z.array(mappingRuleSchema).min(1),
});

const updateTemplateBody = z.object({
  template_name: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(1000).optional(),
  department_id: objectId.nullable().optional(),
  pillar_codes: z.array(z.enum(['E', 'S', 'G', 'GEN'])).optional(),
  document_type: z.enum(EVIDENCE_DOCUMENT_TYPES).optional(),
  supported_formats: z.array(z.string().trim().toLowerCase()).optional(),
  expected_headers: z.array(z.string().trim()).optional(),
  pdf_layout_hints: z.array(z.string().trim()).optional(),
  mapping_rules: z.array(mappingRuleSchema).min(1).optional(),
  change_summary: z.string().trim().max(500).optional().default(''),
  create_new_version: z.boolean().optional().default(false),
});

const saveFromMappingBody = z.object({
  mapping_id: objectId,
  mode: z.enum(['new', 'new_version']).optional().default('new'),
  existing_template_id: objectId.optional(),
  template_name: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(1000).optional().default(''),
  scope: z.enum(TEMPLATE_SCOPES).optional().default('Organisation'),
  source_column: z.string().trim().min(1).max(150).optional(),
  aliases: z.array(z.string().trim()).optional().default([]),
  change_summary: z.string().trim().max(500).optional().default('Saved from reviewed mapping'),
});

const recommendTemplatesBody = z.object({
  document_type: z.enum(EVIDENCE_DOCUMENT_TYPES).optional(),
  headers: z.array(z.string().trim()).optional().default([]),
  file_names: z.array(z.string().trim()).optional().default([]),
  department_id: objectId.nullable().optional(),
  batch_id: objectId.optional(),
});

const applyTemplateBody = z.object({
  batch_id: objectId,
  document_ids: z.array(objectId).optional(),
});

module.exports = {
  listTemplatesQuery,
  createTemplateBody,
  updateTemplateBody,
  saveFromMappingBody,
  recommendTemplatesBody,
  applyTemplateBody,
};
