'use strict';

const mongoose = require('mongoose');
const { MAPPING_METHODS, MAPPING_STATUS } = require('../config/constants');

const evidenceMappingSchema = new mongoose.Schema(
  {
    organization_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    document_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EvidenceDocument',
      required: true,
      index: true,
    },
    kpi_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Kpi',
      default: null,
    },
    kpi_record_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'KpiRecord',
      default: null,
      index: true,
    },
    reporting_period_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ReportingPeriod',
      default: null,
    },
    mapping_method: {
      type: String,
      enum: MAPPING_METHODS,
      default: 'rule_based',
    },
    confidence_score: {
      type: Number,
      min: 0,
      max: 1,
      default: 0,
    },
    explanation: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: '',
    },
    mapping_status: {
      type: String,
      enum: Object.values(MAPPING_STATUS),
      default: MAPPING_STATUS.SUGGESTED,
      index: true,
    },
    extracted_value: {
      type: Number,
      default: null,
    },
    extracted_unit: {
      type: String,
      trim: true,
      maxlength: 50,
      default: null,
    },
    remarks: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: '',
    },
    is_primary: {
      type: Boolean,
      default: false,
    },
    evidence_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Evidence',
      default: null,
    },
    mapping_template_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MappingTemplate',
      default: null,
    },
    mapping_template_version: {
      type: Number,
      default: null,
    },
    confirmed_by_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AppUser',
      default: null,
    },
    confirmed_at: {
      type: Date,
      default: null,
    },
    rejected_by_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AppUser',
      default: null,
    },
    rejected_at: {
      type: Date,
      default: null,
    },
    rejection_reason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    is_active: {
      type: Boolean,
      default: true,
    },
  },
  {
    collection: 'evidence_mappings',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
  },
);

// Prevent duplicate active mappings linking the same document to the same KPI record
evidenceMappingSchema.index(
  { document_id: 1, kpi_record_id: 1 },
  {
    unique: true,
    partialFilterExpression: { is_active: true, kpi_record_id: { $type: 'objectId' } },
  },
);
evidenceMappingSchema.index({ organization_id: 1, mapping_status: 1, created_at: -1 });

module.exports = mongoose.model('EvidenceMapping', evidenceMappingSchema);
