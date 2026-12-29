'use strict';

const mongoose = require('mongoose');
const { ROLES, MEMBERSHIP_STATUS } = require('../config/constants');

const organisationMembershipSchema = new mongoose.Schema(
  {
    user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AppUser',
      required: true,
      index: true,
    },
    organization_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    role: {
      type: String,
      required: true,
      enum: Object.values(ROLES),
    },
    designation: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '',
    },
    status: {
      type: String,
      enum: Object.values(MEMBERSHIP_STATUS),
      default: MEMBERSHIP_STATUS.ACTIVE,
      index: true,
    },
    assigned_by_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AppUser',
      default: null,
    },
    assigned_at: {
      type: Date,
      default: Date.now,
    },
  },
  {
    collection: 'organisation_membership',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    toJSON: { virtuals: true },
  },
);

organisationMembershipSchema.index(
  { user_id: 1, organization_id: 1, role: 1 },
  { unique: true },
);
organisationMembershipSchema.index({ organization_id: 1, status: 1 });

module.exports = mongoose.model('OrganisationMembership', organisationMembershipSchema);
