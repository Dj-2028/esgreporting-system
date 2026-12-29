'use strict';

const mongoose = require('mongoose');

const facilitySchema = new mongoose.Schema(
  {
    organization_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    business_unit_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BusinessUnit',
      default: null,
    },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    code: { type: String, required: true, trim: true, uppercase: true, maxlength: 50 },
    country: { type: String, trim: true, maxlength: 100, default: '' },
    city: { type: String, trim: true, maxlength: 100, default: '' },
    address: { type: String, trim: true, maxlength: 500, default: '' },
    facility_type: { type: String, trim: true, maxlength: 80, default: 'Office' },
    is_active: { type: Boolean, default: true },
  },
  {
    collection: 'facility',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
  },
);

facilitySchema.index({ organization_id: 1, code: 1 }, { unique: true });

module.exports = mongoose.model('Facility', facilitySchema);
