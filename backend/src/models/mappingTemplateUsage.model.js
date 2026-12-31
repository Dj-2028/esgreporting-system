'use strict';

const mongoose = require('mongoose');

const mappingTemplateUsageSchema = new mongoose.Schema(
  {
    template_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MappingTemplate',
      required: true,
      index: true,
    },
    template_version: {
      type: Number,
      required: true,
    },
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
    user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AppUser',
      required: true,
    },
    matched_fields: {
      type: [String],
      default: [],
    },
    unmatched_fields: {
      type: [String],
      default: [],
    },
    mapped_count: {
      type: Number,
      default: 0,
    },
    error_count: {
      type: Number,
      default: 0,
    },
    results_summary: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
  },
  {
    collection: 'mapping_template_usage',
    timestamps: { createdAt: 'used_at', updatedAt: false },
    toJSON: { virtuals: true },
  },
);

mappingTemplateUsageSchema.index({ template_id: 1, used_at: -1 });
mappingTemplateUsageSchema.index({ organization_id: 1, used_at: -1 });

module.exports = mongoose.model('MappingTemplateUsage', mappingTemplateUsageSchema);
