'use strict';

const express = require('express');
const authenticate = require('../middleware/authenticate');
const validate = require('../middleware/validate');
const { idParamSchema } = require('../validators/common.validator');
const v = require('../validators/notification.validator');
const ctrl = require('../controllers/notification.controller');

const router = express.Router();

router.use(authenticate);

router.get('/', validate({ query: v.listNotificationsQuery }), ctrl.listNotifications);
router.get('/unread-count', ctrl.getUnreadCount);
router.post('/read-all', ctrl.markAllAsRead);
router.patch('/:id/read', validate({ params: idParamSchema }), ctrl.markAsRead);
router.delete('/:id', validate({ params: idParamSchema }), ctrl.deleteNotification);

module.exports = router;
