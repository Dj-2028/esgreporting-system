'use strict';

const mongoose = require('mongoose');

const businessUnitSchema = new mongoose.Schema(
  {
    organization_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    code: { type: String, required: true, trim: true, uppercase: true, maxlength: 50 },
    description: { type: String, trim: true, maxlength: 500, default: '' },
    is_active: { type: Boolean, default: true },
  },
  {
    collection: 'business_unit',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
  },
);

businessUnitSchema.index({ organization_id: 1, code: 1 }, { unique: true });

module.exports = mongoose.model('BusinessUnit', businessUnitSchema);
