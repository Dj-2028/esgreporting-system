'use strict';

const asyncHandler = require('../utils/asyncHandler');
const { ok, created, list, noContent } = require('../utils/respond');
const svc = require('../services/bulkEvidence.service');

const createBatch = asyncHandler(async (req, res) => {
  return created(res, await svc.createBatch(req.user, req.body));
});

const listBatches = asyncHandler(async (req, res) => {
  const result = await svc.listBatches(req.user, req.validatedQuery || req.query);
  return list(res, result.data, result.meta);
});

const getBatch = asyncHandler(async (req, res) => {
  return ok(res, await svc.getBatch(req.user, req.params.id));
});

const uploadFilesToBatch = asyncHandler(async (req, res) => {
  const sync = req.query.sync === '1' || req.query.sync === 'true';
  return created(res, await svc.uploadFilesToBatch(req.user, req.params.id, req.files, { sync }));
});

const retryBatchFailures = asyncHandler(async (req, res) => {
  const sync = req.query.sync === '1' || req.query.sync === 'true';
  return ok(res, await svc.retryBatchFailures(req.user, req.params.id, { sync }));
});

const listMappings = asyncHandler(async (req, res) => {
  const result = await svc.listMappings(req.user, req.validatedQuery || req.query);
  return list(res, result.data, result.meta);
});

const getDocumentDetail = asyncHandler(async (req, res) => {
  return ok(res, await svc.getDocumentDetail(req.user, req.params.id));
});

const downloadDocument = asyncHandler(async (req, res) => {
  const inline = req.query.inline === '1' || req.query.inline === 'true';
  const { stream, headers } = await svc.openDocumentDownload(req.user, req.params.id, { inline });
  res.set(headers);
  stream.pipe(res);
});

const retryDocument = asyncHandler(async (req, res) => {
  const sync = req.query.sync === '1' || req.query.sync === 'true';
  return ok(res, await svc.retryDocument(req.user, req.params.id, { sync }));
});

const removeDocument = asyncHandler(async (req, res) => {
  await svc.removeDocument(req.user, req.params.id);
  return noContent(res);
});

const bulkRemoveDocuments = asyncHandler(async (req, res) => {
  return ok(res, await svc.bulkRemoveDocuments(req.user, req.body));
});

const updateMapping = asyncHandler(async (req, res) => {
  return ok(res, await svc.updateMapping(req.user, req.params.id, req.body));
});

const manualAssignDocuments = asyncHandler(async (req, res) => {
  return ok(res, await svc.manualAssignDocuments(req.user, req.body));
});

const confirmMapping = asyncHandler(async (req, res) => {
  return ok(res, await svc.confirmMapping(req.user, req.params.id, req.body));
});

const bulkConfirmMappings = asyncHandler(async (req, res) => {
  return ok(res, await svc.bulkConfirmMappings(req.user, req.body));
});

const rejectMapping = asyncHandler(async (req, res) => {
  return ok(res, await svc.rejectMapping(req.user, req.params.id, req.body));
});

const downloadMappingTemplate = asyncHandler(async (req, res) => {
  const { buffer, contentType, filename } = await svc.downloadMappingTemplate(
    req.user,
    req.validatedQuery || req.query,
  );
  res.set({
    'Content-Type': contentType,
    'Content-Disposition': `attachment; filename="${filename}"`,
    'X-Content-Type-Options': 'nosniff',
  });
  return res.send(buffer);
});

const uploadMappingTemplate = asyncHandler(async (req, res) => {
  return ok(res, await svc.uploadMappingTemplate(req.user, req.params.id, req.file));
});

const listRepository = asyncHandler(async (req, res) => {
  const result = await svc.listRepository(req.user, req.validatedQuery || req.query);
  return list(res, result.data, result.meta);
});

const getAnalytics = asyncHandler(async (req, res) => {
  return ok(res, await svc.getAnalytics(req.user, req.validatedQuery || req.query));
});

module.exports = {
  createBatch,
  listBatches,
  getBatch,
  uploadFilesToBatch,
  retryBatchFailures,
  listMappings,
  getDocumentDetail,
  downloadDocument,
  retryDocument,
  removeDocument,
  bulkRemoveDocuments,
  updateMapping,
  manualAssignDocuments,
  confirmMapping,
  bulkConfirmMappings,
  rejectMapping,
  downloadMappingTemplate,
  uploadMappingTemplate,
  listRepository,
  getAnalytics,
};
