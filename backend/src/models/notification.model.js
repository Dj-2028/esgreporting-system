'use strict';

const mongoose = require('mongoose');
const { NOTIFICATION_TYPES } = require('../config/constants');

const notificationSchema = new mongoose.Schema(
  {
    organization_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AppUser',
      required: true,
      index: true,
    },
    actor_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AppUser',
      default: null,
    },
    type: {
      type: String,
      required: true,
      enum: NOTIFICATION_TYPES,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    link: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },
    entity_name: {
      type: String,
      trim: true,
      maxlength: 100,
      default: null,
    },
    entity_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    is_read: {
      type: Boolean,
      default: false,
      index: true,
    },
    read_at: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'notification',
    timestamps: { createdAt: 'created_at', updatedAt: false },
    toJSON: { virtuals: true },
  },
);

notificationSchema.index({ organization_id: 1, user_id: 1, created_at: -1 });
notificationSchema.index({ organization_id: 1, user_id: 1, is_read: 1 });

module.exports = mongoose.model('Notification', notificationSchema);
