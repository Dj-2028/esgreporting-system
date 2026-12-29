'use strict';

const mongoose = require('mongoose');
const { EMISSION_FACTOR_SOURCES } = require('../config/constants');

const emissionFactorSchema = new mongoose.Schema(
  {
    source: {
      type: String,
      required: true,
      enum: EMISSION_FACTOR_SOURCES,
      index: true,
    },
    version: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40,
    },
    factor_code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 60,
    },
    activity_name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    scope: {
      type: String,
      enum: ['Scope 1', 'Scope 2', 'Scope 3'],
      required: true,
    },
    category: {
      type: String,
      trim: true,
      maxlength: 100,
      default: 'General',
    },
    activity_unit: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40,
    },
    kg_co2e_per_unit: {
      type: Number,
      required: true,
      min: 0,
    },
    region: {
      type: String,
      trim: true,
      maxlength: 80,
      default: 'Global',
    },
    effective_year: {
      type: Number,
      required: true,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    is_active: {
      type: Boolean,
      default: true,
    },
    created_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AppUser',
      default: null,
    },
  },
  {
    collection: 'emission_factor',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
  },
);

emissionFactorSchema.index(
  { source: 1, factor_code: 1, version: 1 },
  { unique: true },
);

module.exports = mongoose.model('EmissionFactor', emissionFactorSchema);
