'use strict';

const mongoose = require('mongoose');
const { STANDARD_CATEGORIES } = require('../config/constants');

const esgStandardSchema = new mongoose.Schema(
  {
    standard_code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 30,
    },
    standard_name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },
    category: {
      type: String,
      enum: STANDARD_CATEGORIES,
      default: 'reporting_standard',
    },
    version_label: {
      type: String,
      required: true,
      trim: true,
      maxlength: 50,
    },
    version_number: {
      type: Number,
      default: 1,
    },
    issuing_body: {
      type: String,
      trim: true,
      maxlength: 150,
      default: '',
    },
    description: {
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
    collection: 'esg_standard',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
  },
);

esgStandardSchema.index({ standard_code: 1 }, { unique: true });

module.exports = mongoose.model('EsgStandard', esgStandardSchema);

