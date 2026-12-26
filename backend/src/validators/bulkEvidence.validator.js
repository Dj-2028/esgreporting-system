'use strict';

const { z } = require('zod');
const { objectId } = require('./common.validator');
const { EVIDENCE_DOCUMENT_TYPES, MAPPING_STATUS } = require('../config/constants');

const createBatchBody = z.object({
  reporting_period_id: objectId,
  department_id: objectId.optional().nullable(),
  notes: z.string().trim().max(1000).optional(),
});

const listBatchesQuery = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  reporting_period_id: objectId.optional(),
  department_id: objectId.optional(),
  status: z.string().optional(),
  q: z.string().max(100).optional(),
});

const listMappingsQuery = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  batch_id: objectId.optional(),
  reporting_period_id: objectId.optional(),
  department_id: objectId.optional(),
  document_type: z.enum(EVIDENCE_DOCUMENT_TYPES).optional(),
  mapping_status: z.string().optional(),
  q: z.string().max(100).optional(),
});

const updateMappingBody = z.object({
  kpi_id: objectId.optional(),
  kpi_record_id: objectId.optional(),
  reporting_period_id: objectId.optional(),
  extracted_value: z.number().finite().min(0).max(1e14).nullable().optional(),
  extracted_unit: z.string().trim().max(50).nullable().optional(),
  remarks: z.string().trim().max(2000).optional(),
});

const confirmMappingBody = z.object({
  kpi_record_id: objectId.optional(),
  extracted_value: z.number().finite().min(0).max(1e14).nullable().optional(),
  extracted_unit: z.string().trim().max(50).nullable().optional(),
  remarks: z.string().trim().max(2000).optional(),
});

const bulkConfirmBody = z.object({
  mapping_ids: z.array(objectId).min(1).max(100),
});

const rejectMappingBody = z.object({
  reason: z.string().trim().max(1000).optional().default(''),
});

const manualAssignBody = z.object({
  document_ids: z.array(objectId).min(1).max(100),
  kpi_record_id: objectId,
  extracted_value: z.number().finite().min(0).max(1e14).nullable().optional(),
  extracted_unit: z.string().trim().max(50).nullable().optional(),
  remarks: z.string().trim().max(2000).optional(),
});

const bulkRemoveBody = z.object({
  document_ids: z.array(objectId).min(1).max(100),
});

const templateDownloadQuery = z.object({
  format: z.enum(['xlsx', 'csv']).optional().default('xlsx'),
  batch_id: objectId.optional(),
});

const analyticsQuery = z.object({
  reporting_period_id: objectId.optional(),
  department_id: objectId.optional(),
  document_type: z.enum(EVIDENCE_DOCUMENT_TYPES).optional(),
  mapping_status: z.enum(Object.values(MAPPING_STATUS)).optional(),
});

module.exports = {
  createBatchBody,
  listBatchesQuery,
  listMappingsQuery,
  updateMappingBody,
  confirmMappingBody,
  bulkConfirmBody,
  rejectMappingBody,
  manualAssignBody,
  bulkRemoveBody,
  templateDownloadQuery,
  analyticsQuery,
};
