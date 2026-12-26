'use strict';

const mongoose = require('mongoose');
const { EVIDENCE_DOCUMENT_TYPES, MAPPING_STATUS } = require('../config/constants');

const extractedDataSchema = new mongoose.Schema(
  {
    document_type: { type: String, default: null },
    document_date: { type: String, default: null },
    reporting_date_range: { type: String, default: null },
    department: { type: String, default: null },
    organization_or_facility: { type: String, default: null },
    reference_number: { type: String, default: null },
    measurement_value: { type: Number, default: null },
    unit: { type: String, default: null },
    keywords: { type: [String], default: [] },
    supporting_text: { type: String, maxlength: 4000, default: null },
    raw_text_preview: { type: String, maxlength: 8000, default: null },
    extraction_method: { type: String, default: null },
    ocr_status: {
      type: String,
      enum: ['not_needed', 'completed', 'unavailable', 'failed'],
      default: 'not_needed',
    },
    unavailable_fields: { type: [String], default: [] },
  },
  { _id: false },
);

const evidenceDocumentSchema = new mongoose.Schema(
  {
    organization_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    batch_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EvidenceBatch',
      required: true,
      index: true,
    },
    reporting_period_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ReportingPeriod',
      default: null,
      index: true,
    },
    department_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null,
    },
    uploaded_by_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AppUser',
      required: true,
    },
    file_name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    storage_key: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    file_hash: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    mime_type: {
      type: String,
      trim: true,
      default: '',
    },
    file_size_bytes: {
      type: Number,
      default: 0,
    },
    is_duplicate: {
      type: Boolean,
      default: false,
    },
    duplicate_of_document_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EvidenceDocument',
      default: null,
    },
    document_type: {
      type: String,
      enum: EVIDENCE_DOCUMENT_TYPES,
      default: 'Other Supporting Evidence',
    },
    classification_confidence: {
      type: Number,
      min: 0,
      max: 1,
      default: 0,
    },
    extraction_status: {
      type: String,
      enum: ['Pending', 'Processing', 'Completed', 'Partial', 'Failed'],
      default: 'Pending',
    },
    extraction_error: {
      type: String,
      default: null,
    },
    extracted_data: {
      type: extractedDataSchema,
      default: () => ({}),
    },
    mapping_status: {
      type: String,
      enum: Object.values(MAPPING_STATUS),
      default: MAPPING_STATUS.PROCESSING,
      index: true,
    },
    is_active: {
      type: Boolean,
      default: true,
    },
  },
  {
    collection: 'evidence_documents',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
  },
);

evidenceDocumentSchema.index({ organization_id: 1, file_hash: 1 });
evidenceDocumentSchema.index({ organization_id: 1, batch_id: 1, is_active: 1 });
evidenceDocumentSchema.index({ organization_id: 1, mapping_status: 1, created_at: -1 });

module.exports = mongoose.model('EvidenceDocument', evidenceDocumentSchema);
