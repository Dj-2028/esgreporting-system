'use strict';

const mongoose = require('mongoose');
const { BATCH_STATUS } = require('../config/constants');

const evidenceBatchSchema = new mongoose.Schema(
  {
    batch_code: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 64,
    },
    organization_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    reporting_period_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ReportingPeriod',
      required: true,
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
    status: {
      type: String,
      enum: Object.values(BATCH_STATUS),
      default: BATCH_STATUS.PENDING,
    },
    total_files: { type: Number, default: 0 },
    processed_files: { type: Number, default: 0 },
    failed_files: { type: Number, default: 0 },
    duplicate_files: { type: Number, default: 0 },
    suggested_files: { type: Number, default: 0 },
    confirmed_files: { type: Number, default: 0 },
    unmapped_files: { type: Number, default: 0 },
    template_file_name: { type: String, trim: true, default: null },
    mapping_template_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MappingTemplate',
      default: null,
    },
    mapping_template_version: {
      type: Number,
      default: null,
    },
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
  },
  {
    collection: 'evidence_batches',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
  },
);

evidenceBatchSchema.index({ organization_id: 1, created_at: -1 });
evidenceBatchSchema.index({ organization_id: 1, reporting_period_id: 1 });

module.exports = mongoose.model('EvidenceBatch', evidenceBatchSchema);
