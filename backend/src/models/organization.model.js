'use strict';

const mongoose = require('mongoose');
const { ORG_STATUS, EMISSION_FACTOR_SOURCES } = require('../config/constants');

const reportingSettingsSchema = new mongoose.Schema(
  {
    currency: { type: String, trim: true, maxlength: 10, default: 'USD' },
    financial_year: { type: String, trim: true, maxlength: 30, default: 'Apr-Mar' },
    reporting_frequency: {
      type: String,
      enum: ['Monthly', 'Quarterly', 'Annual'],
      default: 'Quarterly',
    },
    emission_factor_source: {
      type: String,
      enum: EMISSION_FACTOR_SOURCES,
      default: 'UK DEFRA/DESNZ',
    },
    reporting_boundary: {
      type: String,
      enum: ['Operational Control', 'Financial Control', 'Equity Share'],
      default: 'Operational Control',
    },
  },
  { _id: false },
);

const organizationSchema = new mongoose.Schema(
  {
    organization_name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    slug: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 120,
      default: null,
    },
    organization_code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      maxlength: 50,
      match: /^[A-Z0-9_-]{2,50}$/,
    },
    industry: { type: String, trim: true, maxlength: 120, default: '' },
    country: { type: String, trim: true, maxlength: 100, default: '' },
    registration_number: { type: String, trim: true, maxlength: 100, default: '' },
    address: { type: String, trim: true, maxlength: 500, default: '' },
    website: { type: String, trim: true, maxlength: 255, default: '' },
    logo: { type: String, trim: true, maxlength: 1000, default: '' },
    status: {
      type: String,
      enum: Object.values(ORG_STATUS),
      default: ORG_STATUS.ACTIVE,
      index: true,
    },
    reporting_settings: {
      type: reportingSettingsSchema,
      default: () => ({}),
    },
    selected_standards: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'EsgStandard',
      },
    ],
    created_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AppUser',
      default: null,
    },
    is_active: {
      type: Boolean,
      default: true,
    },
  },
  {
    collection: 'organization',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
  },
);

organizationSchema.pre('validate', function syncSlugAndStatus(next) {
  if (!this.slug && this.organization_code) {
    this.slug = String(this.organization_code).toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  }
  if (this.status === ORG_STATUS.ACTIVE) {
    this.is_active = true;
  } else if (this.status === ORG_STATUS.SUSPENDED || this.status === ORG_STATUS.ARCHIVED) {
    this.is_active = false;
  }
  next();
});

organizationSchema.index({ organization_name: 1 }, { unique: true });
organizationSchema.index({ organization_code: 1 }, { unique: true });

module.exports = mongoose.model('Organization', organizationSchema);

