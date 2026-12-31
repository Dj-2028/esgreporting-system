'use strict';

const mongoose = require('mongoose');
const {
  EVIDENCE_DOCUMENT_TYPES,
  TEMPLATE_SCOPES,
  TEMPLATE_STATUS,
  TEMPLATE_DATA_TYPES,
} = require('../config/constants');

/**
 * Reusable mapping rule — describes HOW to map columns/fields/layouts to KPIs.
 * Never stores previously extracted KPI values.
 */
const mappingRuleSchema = new mongoose.Schema(
  {
    source_column: { type: String, required: true, trim: true, maxlength: 150 },
    aliases: { type: [String], default: [] },
    kpi_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Kpi', default: null },
    kpi_code: { type: String, trim: true, uppercase: true, maxlength: 50, default: '' },
    kpi_template_id: { type: mongoose.Schema.Types.ObjectId, ref: 'KpiTemplate', default: null },
    disclosure_codes: { type: [String], default: [] },
    pillar_code: { type: String, enum: ['E', 'S', 'G', 'GEN', ''], default: '' },
    data_type: { type: String, enum: TEMPLATE_DATA_TYPES, default: 'number' },
    unit: { type: String, trim: true, maxlength: 50, default: '' },
    extraction_rule: { type: String, trim: true, maxlength: 500, default: '' },
    validation_rule: {
      required: { type: Boolean, default: false },
      min: { type: Number, default: null },
      max: { type: Number, default: null },
      regex: { type: String, trim: true, maxlength: 300, default: '' },
    },
    remarks_template: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { _id: false },
);

const versionSnapshotSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    template_name: { type: String, required: true },
    description: { type: String, default: '' },
    document_type: { type: String, default: '' },
    supported_formats: { type: [String], default: [] },
    mapping_rules: { type: [mappingRuleSchema], default: [] },
    pdf_layout_hints: { type: [String], default: [] },
    change_summary: { type: String, default: '' },
    updated_by_user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AppUser', default: null },
    created_at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const mappingTemplateSchema = new mongoose.Schema(
  {
    template_code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 60,
    },
    template_name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    scope: {
      type: String,
      required: true,
      enum: TEMPLATE_SCOPES,
      default: 'Organisation',
      index: true,
    },
    organization_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      default: null,
      index: true,
    },
    department_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Department',
      default: null,
    },
    pillar_codes: {
      type: [String],
      default: [],
    },
    document_type: {
      type: String,
      enum: EVIDENCE_DOCUMENT_TYPES,
      default: 'Other Supporting Evidence',
      index: true,
    },
    supported_formats: {
      type: [String],
      default: ['csv', 'xlsx'],
    },
    expected_headers: {
      type: [String],
      default: [],
    },
    pdf_layout_hints: {
      type: [String],
      default: [],
    },
    mapping_rules: {
      type: [mappingRuleSchema],
      default: [],
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
    },
    version_history: {
      type: [versionSnapshotSchema],
      default: [],
    },
    parent_template_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MappingTemplate',
      default: null,
    },
    status: {
      type: String,
      enum: Object.values(TEMPLATE_STATUS),
      default: TEMPLATE_STATUS.ACTIVE,
      index: true,
    },
    is_approved: {
      type: Boolean,
      default: false,
    },
    created_by_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AppUser',
      required: true,
    },
    approved_by_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AppUser',
      default: null,
    },
    approved_at: {
      type: Date,
      default: null,
    },
    usage_count: {
      type: Number,
      default: 0,
    },
    last_used_at: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'mapping_templates',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
  },
);

mappingTemplateSchema.index({ organization_id: 1, template_code: 1 }, { unique: true });
mappingTemplateSchema.index({ scope: 1, status: 1, document_type: 1 });
mappingTemplateSchema.index({ organization_id: 1, status: 1, department_id: 1 });

module.exports = mongoose.model('MappingTemplate', mappingTemplateSchema);
