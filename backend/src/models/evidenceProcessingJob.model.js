'use strict';

const mongoose = require('mongoose');
const { JOB_STATUS } = require('../config/constants');

const evidenceProcessingJobSchema = new mongoose.Schema(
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
    document_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EvidenceDocument',
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: Object.values(JOB_STATUS),
      default: JOB_STATUS.QUEUED,
      index: true,
    },
    attempts: { type: Number, default: 0 },
    max_attempts: { type: Number, default: 3 },
    last_error: { type: String, default: null },
    started_at: { type: Date, default: null },
    completed_at: { type: Date, default: null },
  },
  {
    collection: 'evidence_processing_jobs',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
  },
);

evidenceProcessingJobSchema.index({ batch_id: 1, status: 1 });

module.exports = mongoose.model('EvidenceProcessingJob', evidenceProcessingJobSchema);
