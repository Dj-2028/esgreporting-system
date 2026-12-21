'use strict';

const { z } = require('zod');
const { NOTIFICATION_TYPES } = require('../config/constants');

const listNotificationsQuery = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  is_read: z.enum(['true', 'false']).optional(),
  type: z.enum(NOTIFICATION_TYPES).optional(),
});

module.exports = {
  listNotificationsQuery,
};
