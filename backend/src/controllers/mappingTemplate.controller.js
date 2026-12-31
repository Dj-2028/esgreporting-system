'use strict';

const asyncHandler = require('../utils/asyncHandler');
const { ok, created, list } = require('../utils/respond');
const svc = require('../services/mappingTemplate.service');

const listTemplates = asyncHandler(async (req, res) => {
  const result = await svc.listTemplates(req.user, req.validatedQuery || req.query);
  return list(res, result.data, result.meta);
});

const getTemplate = asyncHandler(async (req, res) =>
  ok(res, await svc.getTemplate(req.user, req.params.id)),
);

const createTemplate = asyncHandler(async (req, res) =>
  created(res, await svc.createTemplate(req.user, req.body)),
);

const updateTemplate = asyncHandler(async (req, res) =>
  ok(res, await svc.updateTemplate(req.user, req.params.id, req.body)),
);

const duplicateTemplate = asyncHandler(async (req, res) =>
  created(res, await svc.duplicateTemplate(req.user, req.params.id)),
);

const archiveTemplate = asyncHandler(async (req, res) =>
  ok(res, await svc.setTemplateStatus(req.user, req.params.id, 'Archived')),
);

const restoreTemplate = asyncHandler(async (req, res) =>
  ok(res, await svc.setTemplateStatus(req.user, req.params.id, 'Active')),
);

const approveTemplate = asyncHandler(async (req, res) =>
  ok(res, await svc.approveTemplate(req.user, req.params.id)),
);

const listTemplateUsage = asyncHandler(async (req, res) => {
  const result = await svc.listTemplateUsage(req.user, req.params.id, req.query);
  return list(res, result.data, result.meta);
});

const saveFromMapping = asyncHandler(async (req, res) =>
  created(res, await svc.saveFromMapping(req.user, req.body)),
);

const importTemplateFile = asyncHandler(async (req, res) =>
  created(res, await svc.importTemplateFile(req.user, req.file, req.body || {})),
);

const recommendTemplates = asyncHandler(async (req, res) =>
  ok(res, await svc.recommendTemplates(req.user, req.body)),
);

const applyTemplateToBatch = asyncHandler(async (req, res) =>
  ok(res, await svc.applyTemplateToBatch(req.user, req.params.id, req.body)),
);

module.exports = {
  listTemplates,
  getTemplate,
  createTemplate,
  updateTemplate,
  duplicateTemplate,
  archiveTemplate,
  restoreTemplate,
  approveTemplate,
  listTemplateUsage,
  saveFromMapping,
  importTemplateFile,
  recommendTemplates,
  applyTemplateToBatch,
};
