'use strict';

const express = require('express');
const { ROLES } = require('../config/constants');
const authenticate = require('../middleware/authenticate');
const { authorize } = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { uploadBulkEvidence, uploadMappingTemplate } = require('../middleware/upload');
const { idParamSchema } = require('../validators/common.validator');
const v = require('../validators/bulkEvidence.validator');
const ctrl = require('../controllers/bulkEvidence.controller');
const tplV = require('../validators/mappingTemplate.validator');
const tplCtrl = require('../controllers/mappingTemplate.controller');

const router = express.Router();
const { ADMIN, ORG_ADMIN, SUPER_ADMIN, DATA_OWNER, APPROVER, VIEWER } = ROLES;

router.use(authenticate);

// Analytics & Repository
router.get('/analytics', validate({ query: v.analyticsQuery }), ctrl.getAnalytics);
router.get('/repository', authorize(ADMIN, DATA_OWNER, APPROVER, VIEWER), validate({ query: v.listMappingsQuery }), ctrl.listRepository);

// Mapping template download / upload
router.get('/templates/mapping', authorize(ADMIN, DATA_OWNER), validate({ query: v.templateDownloadQuery }), ctrl.downloadMappingTemplate);
router.post(
  '/batches/:id/template',
  authorize(ADMIN, DATA_OWNER),
  validate({ params: idParamSchema }),
  uploadMappingTemplate,
  ctrl.uploadMappingTemplate,
);

// Upload batches
router.get('/batches', authorize(ADMIN, DATA_OWNER, APPROVER), validate({ query: v.listBatchesQuery }), ctrl.listBatches);
router.post('/batches', authorize(ADMIN, DATA_OWNER), validate({ body: v.createBatchBody }), ctrl.createBatch);
router.get('/batches/:id', authorize(ADMIN, DATA_OWNER, APPROVER), validate({ params: idParamSchema }), ctrl.getBatch);
router.post(
  '/batches/:id/files',
  authorize(ADMIN, DATA_OWNER),
  validate({ params: idParamSchema }),
  uploadBulkEvidence,
  ctrl.uploadFilesToBatch,
);
router.post(
  '/batches/:id/retry-failed',
  authorize(ADMIN, DATA_OWNER),
  validate({ params: idParamSchema }),
  ctrl.retryBatchFailures,
);

// Documents
router.get('/documents/:id', validate({ params: idParamSchema }), ctrl.getDocumentDetail);
router.get('/documents/:id/download', validate({ params: idParamSchema }), ctrl.downloadDocument);
router.post('/documents/:id/retry', authorize(ADMIN, DATA_OWNER), validate({ params: idParamSchema }), ctrl.retryDocument);
router.delete('/documents/:id', authorize(ADMIN, DATA_OWNER), validate({ params: idParamSchema }), ctrl.removeDocument);
router.post('/documents/bulk-remove', authorize(ADMIN, DATA_OWNER), validate({ body: v.bulkRemoveBody }), ctrl.bulkRemoveDocuments);

// Mappings
router.get('/mappings', authorize(ADMIN, DATA_OWNER, APPROVER, VIEWER), validate({ query: v.listMappingsQuery }), ctrl.listMappings);
router.post('/mappings/manual-assign', authorize(ADMIN, DATA_OWNER), validate({ body: v.manualAssignBody }), ctrl.manualAssignDocuments);
router.post('/mappings/bulk-confirm', authorize(ADMIN, DATA_OWNER), validate({ body: v.bulkConfirmBody }), ctrl.bulkConfirmMappings);
router.patch('/mappings/:id', authorize(ADMIN, DATA_OWNER), validate({ params: idParamSchema, body: v.updateMappingBody }), ctrl.updateMapping);
router.post('/mappings/:id/confirm', authorize(ADMIN, DATA_OWNER), validate({ params: idParamSchema, body: v.confirmMappingBody }), ctrl.confirmMapping);
router.post('/mappings/:id/reject', authorize(ADMIN, DATA_OWNER), validate({ params: idParamSchema, body: v.rejectMappingBody }), ctrl.rejectMapping);

// Reusable Mapping Template Library
router.get('/mapping-templates', authorize(SUPER_ADMIN, ADMIN, ORG_ADMIN, DATA_OWNER, APPROVER, VIEWER), validate({ query: tplV.listTemplatesQuery }), tplCtrl.listTemplates);
router.post('/mapping-templates', authorize(SUPER_ADMIN, ADMIN, ORG_ADMIN, DATA_OWNER), validate({ body: tplV.createTemplateBody }), tplCtrl.createTemplate);
router.post('/mapping-templates/import', authorize(SUPER_ADMIN, ADMIN, ORG_ADMIN, DATA_OWNER), uploadMappingTemplate, tplCtrl.importTemplateFile);
router.post('/mapping-templates/save-from-mapping', authorize(SUPER_ADMIN, ADMIN, ORG_ADMIN, DATA_OWNER), validate({ body: tplV.saveFromMappingBody }), tplCtrl.saveFromMapping);
router.post('/mapping-templates/recommend', authorize(SUPER_ADMIN, ADMIN, ORG_ADMIN, DATA_OWNER), validate({ body: tplV.recommendTemplatesBody }), tplCtrl.recommendTemplates);
router.get('/mapping-templates/:id', authorize(SUPER_ADMIN, ADMIN, ORG_ADMIN, DATA_OWNER, APPROVER, VIEWER), validate({ params: idParamSchema }), tplCtrl.getTemplate);
router.patch('/mapping-templates/:id', authorize(SUPER_ADMIN, ADMIN, ORG_ADMIN), validate({ params: idParamSchema, body: tplV.updateTemplateBody }), tplCtrl.updateTemplate);
router.post('/mapping-templates/:id/duplicate', authorize(SUPER_ADMIN, ADMIN, ORG_ADMIN, DATA_OWNER), validate({ params: idParamSchema }), tplCtrl.duplicateTemplate);
router.post('/mapping-templates/:id/archive', authorize(SUPER_ADMIN, ADMIN, ORG_ADMIN), validate({ params: idParamSchema }), tplCtrl.archiveTemplate);
router.post('/mapping-templates/:id/restore', authorize(SUPER_ADMIN, ADMIN, ORG_ADMIN), validate({ params: idParamSchema }), tplCtrl.restoreTemplate);
router.post('/mapping-templates/:id/approve', authorize(SUPER_ADMIN, ADMIN, ORG_ADMIN), validate({ params: idParamSchema }), tplCtrl.approveTemplate);
router.get('/mapping-templates/:id/usage', authorize(SUPER_ADMIN, ADMIN, ORG_ADMIN, DATA_OWNER, APPROVER), validate({ params: idParamSchema }), tplCtrl.listTemplateUsage);
router.post('/mapping-templates/:id/apply', authorize(SUPER_ADMIN, ADMIN, ORG_ADMIN, DATA_OWNER), validate({ params: idParamSchema, body: tplV.applyTemplateBody }), tplCtrl.applyTemplateToBatch);

module.exports = router;
