'use strict';

const express = require('express');

const router = express.Router();

router.use('/health', require('./health.routes'));
router.use('/auth', require('./auth.routes'));
router.use('/super-admin', require('./superAdmin.routes'));
router.use('/notifications', require('./notification.routes'));
router.use('/evidence-management', require('./bulkEvidence.routes'));
router.use('/', require('./masterdata.routes'));
router.use('/', require('./cycle.routes'));

module.exports = router;
