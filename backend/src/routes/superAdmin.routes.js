'use strict';

const express = require('express');
const authenticate = require('../middleware/authenticate');
const { requireSuperAdmin } = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { idParamSchema } = require('../validators/common.validator');
const v = require('../validators/superAdmin.validator');
const ctrl = require('../controllers/superAdmin.controller');

const router = express.Router();

router.use(authenticate, requireSuperAdmin);

router.get('/dashboard', ctrl.getDashboard);

router.get('/organisations', ctrl.listOrganisations);
router.post('/organisations', validate({ body: v.createOrganisationBody }), ctrl.createOrganisation);
router.get('/organisations/:id', validate({ params: idParamSchema }), ctrl.getOrganisation);
router.patch(
  '/organisations/:id',
  validate({ params: idParamSchema, body: v.updateOrganisationBody }),
  ctrl.updateOrganisation,
);
router.patch(
  '/organisations/:id/status',
  validate({ params: idParamSchema, body: v.updateOrgStatusBody }),
  ctrl.updateOrganisationStatus,
);
router.delete(
  '/organisations/:id',
  validate({ params: idParamSchema }),
  ctrl.deleteOrganisation,
);
router.post(
  '/organisations/:id/admins',
  validate({ params: idParamSchema, body: v.assignOrgAdminBody }),
  ctrl.assignOrganisationAdmin,
);

router.get('/audit-logs', ctrl.listAuditLogs);

// Global ESG Standards catalogue
router.get('/standards', ctrl.listGlobalStandards);
router.post('/standards', validate({ body: v.createStandardBody }), ctrl.createGlobalStandard);
router.patch(
  '/standards/:id',
  validate({ params: idParamSchema, body: v.updateStandardBody }),
  ctrl.updateGlobalStandard,
);

// Version-controlled Emission Factor Library
router.get('/emission-factors', ctrl.listEmissionFactors);
router.post('/emission-factors', validate({ body: v.createEmissionFactorBody }), ctrl.createEmissionFactor);
router.patch(
  '/emission-factors/:id',
  validate({ params: idParamSchema, body: v.updateEmissionFactorBody }),
  ctrl.updateEmissionFactor,
);

// Global KPI Templates
router.get('/kpi-templates', ctrl.listKpiTemplates);
router.post('/kpi-templates', validate({ body: v.createKpiTemplateBody }), ctrl.createKpiTemplate);

module.exports = router;
