'use strict';

const asyncHandler = require('../utils/asyncHandler');
const { ok, list, noContent } = require('../utils/respond');
const notificationService = require('../services/notification.service');

const listNotifications = asyncHandler(async (req, res) => {
  const result = await notificationService.listNotifications(req.user, req.validatedQuery || req.query);
  return list(res, result.data, result.meta);
});

const getUnreadCount = asyncHandler(async (req, res) => {
  const result = await notificationService.getUnreadCount(req.user);
  return ok(res, result);
});

const markAsRead = asyncHandler(async (req, res) => {
  const doc = await notificationService.markAsRead(req.user, req.params.id);
  return ok(res, doc);
});

const markAllAsRead = asyncHandler(async (req, res) => {
  const result = await notificationService.markAllAsRead(req.user);
  return ok(res, result);
});

const deleteNotification = asyncHandler(async (req, res) => {
  await notificationService.deleteNotification(req.user, req.params.id);
  return noContent(res);
});

module.exports = {
  listNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  deleteNotification,
};
