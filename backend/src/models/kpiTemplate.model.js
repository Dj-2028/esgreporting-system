'use strict';

const mongoose = require('mongoose');
const { KPI_FREQUENCY } = require('../config/constants');

const kpiTemplateSchema = new mongoose.Schema(
  {
    kpi_code: { type: String, required: true, trim: true, uppercase: true, maxlength: 50 },
    kpi_name: { type: String, required: true, trim: true, maxlength: 255 },
    pillar_code: { type: String, required: true, enum: ['E', 'S', 'G', 'GEN'] },
    unit_of_measurement: { type: String, required: true, trim: true, maxlength: 50 },
    frequency: { type: String, enum: KPI_FREQUENCY, default: 'Quarterly' },
    calculation_method: { type: String, trim: true, maxlength: 1000, default: '' },
    standard_code: { type: String, trim: true, uppercase: true, maxlength: 30, default: 'GRI' },
    disclosure_code: { type: String, trim: true, maxlength: 60, default: '' },
    is_active: { type: Boolean, default: true },
  },
  {
    collection: 'kpi_template',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
  },
);

kpiTemplateSchema.index({ kpi_code: 1 }, { unique: true });

module.exports = mongoose.model('KpiTemplate', kpiTemplateSchema);
