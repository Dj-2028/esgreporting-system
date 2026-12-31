'use strict';

const asyncHandler = require('../utils/asyncHandler');
const { ok, created, list } = require('../utils/respond');
const svc = require('../services/superAdmin.service');

const getDashboard = asyncHandler(async (_req, res) => ok(res, await svc.getDashboard()));

const listOrganisations = asyncHandler(async (req, res) => {
  const result = await svc.listOrganisations(req.query);
  return list(res, result.data, result.meta);
});

const createOrganisation = asyncHandler(async (req, res) =>
  created(res, await svc.createOrganisation(req.user, req.body)),
);

const getOrganisation = asyncHandler(async (req, res) =>
  ok(res, await svc.getOrganisation(req.user, req.params.id)),
);

const updateOrganisation = asyncHandler(async (req, res) =>
  ok(res, await svc.updateOrganisation(req.user, req.params.id, req.body)),
);

const updateOrganisationStatus = asyncHandler(async (req, res) =>
  ok(res, await svc.updateOrganisationStatus(req.user, req.params.id, req.body)),
);

const deleteOrganisation = asyncHandler(async (req, res) =>
  ok(res, await svc.deleteOrganisation(req.user, req.params.id)),
);

const assignOrganisationAdmin = asyncHandler(async (req, res) =>
  created(res, await svc.assignOrganisationAdmin(req.user, req.params.id, req.body)),
);

const listAuditLogs = asyncHandler(async (req, res) => {
  const result = await svc.listAuditLogs(req.query);
  return list(res, result.data, result.meta);
});

const listGlobalStandards = asyncHandler(async (req, res) =>
  ok(res, await svc.listGlobalStandards(req.query)),
);
const createGlobalStandard = asyncHandler(async (req, res) =>
  created(res, await svc.createGlobalStandard(req.user, req.body)),
);
const updateGlobalStandard = asyncHandler(async (req, res) =>
  ok(res, await svc.updateGlobalStandard(req.user, req.params.id, req.body)),
);

const listEmissionFactors = asyncHandler(async (req, res) => {
  const result = await svc.listEmissionFactors(req.query);
  return list(res, result.data, result.meta);
});
const createEmissionFactor = asyncHandler(async (req, res) =>
  created(res, await svc.createEmissionFactor(req.user, req.body)),
);
const updateEmissionFactor = asyncHandler(async (req, res) =>
  ok(res, await svc.updateEmissionFactor(req.user, req.params.id, req.body)),
);

const listKpiTemplates = asyncHandler(async (_req, res) =>
  ok(res, await svc.listKpiTemplates()),
);
const createKpiTemplate = asyncHandler(async (req, res) =>
  created(res, await svc.createKpiTemplate(req.user, req.body)),
);

module.exports = {
  getDashboard,
  listOrganisations,
  createOrganisation,
  getOrganisation,
  updateOrganisation,
  updateOrganisationStatus,
  deleteOrganisation,
  assignOrganisationAdmin,
  listAuditLogs,
  listGlobalStandards,
  createGlobalStandard,
  updateGlobalStandard,
  listEmissionFactors,
  createEmissionFactor,
  updateEmissionFactor,
  listKpiTemplates,
  createKpiTemplate,
};
