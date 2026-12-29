'use strict';

const { z } = require('zod');
const { objectId, email, organizationCode } = require('./common.validator');
const {
  ORG_STATUS,
  STANDARD_CATEGORIES,
  EMISSION_FACTOR_SOURCES,
  KPI_FREQUENCY,
} = require('../config/constants');

const reportingSettingsSchema = z
  .object({
    currency: z.string().trim().max(10).optional(),
    financial_year: z.string().trim().max(30).optional(),
    reporting_frequency: z.enum(['Monthly', 'Quarterly', 'Annual']).optional(),
    emission_factor_source: z.enum(EMISSION_FACTOR_SOURCES).optional(),
    reporting_boundary: z.enum(['Operational Control', 'Financial Control', 'Equity Share']).optional(),
  })
  .optional();

const createOrganisationBody = z.object({
  organization_name: z.string().trim().min(2).max(200),
  organization_code: organizationCode,
  industry: z.string().trim().max(120).optional(),
  country: z.string().trim().max(100).optional(),
  registration_number: z.string().trim().max(100).optional(),
  address: z.string().trim().max(500).optional(),
  website: z.string().trim().max(255).optional(),
  logo: z.string().trim().max(1000).optional(),
  reporting_settings: reportingSettingsSchema,
  selected_standards: z.array(objectId).optional(),
  kpi_template_ids: z.array(objectId).optional(),
  admin: z
    .object({
      display_name: z.string().trim().min(2).max(150),
      email,
      designation: z.string().trim().max(120).optional(),
      password: z.string().min(10).max(128).optional(),
    })
    .optional(),
});

const updateOrganisationBody = z.object({
  organization_name: z.string().trim().min(2).max(200).optional(),
  industry: z.string().trim().max(120).optional(),
  country: z.string().trim().max(100).optional(),
  registration_number: z.string().trim().max(100).optional(),
  address: z.string().trim().max(500).optional(),
  website: z.string().trim().max(255).optional(),
  logo: z.string().trim().max(1000).optional(),
  reporting_settings: reportingSettingsSchema,
  selected_standards: z.array(objectId).optional(),
});

const updateOrgStatusBody = z.object({
  status: z.enum(Object.values(ORG_STATUS)),
  reason: z.string().trim().max(500).optional(),
});

const assignOrgAdminBody = z.object({
  display_name: z.string().trim().min(2).max(150),
  email,
  designation: z.string().trim().max(120).optional(),
  password: z.string().min(10).max(128).optional(),
});

const createStandardBody = z.object({
  standard_code: z.string().trim().min(2).max(30),
  standard_name: z.string().trim().min(2).max(150),
  category: z.enum(STANDARD_CATEGORIES).optional().default('reporting_standard'),
  version_label: z.string().trim().min(1).max(50),
  issuing_body: z.string().trim().max(150).optional(),
  description: z.string().trim().max(1000).optional(),
});

const updateStandardBody = z.object({
  standard_name: z.string().trim().min(2).max(150).optional(),
  category: z.enum(STANDARD_CATEGORIES).optional(),
  version_label: z.string().trim().min(1).max(50).optional(),
  issuing_body: z.string().trim().max(150).optional(),
  description: z.string().trim().max(1000).optional(),
  is_active: z.boolean().optional(),
});

const createEmissionFactorBody = z.object({
  source: z.enum(EMISSION_FACTOR_SOURCES),
  version: z.string().trim().min(1).max(40),
  factor_code: z.string().trim().min(2).max(60),
  activity_name: z.string().trim().min(2).max(200),
  scope: z.enum(['Scope 1', 'Scope 2', 'Scope 3']),
  category: z.string().trim().max(100).optional(),
  activity_unit: z.string().trim().min(1).max(40),
  kg_co2e_per_unit: z.number().finite().min(0),
  region: z.string().trim().max(80).optional(),
  effective_year: z.coerce.number().int().min(1990).max(2100),
  notes: z.string().trim().max(500).optional(),
});

const updateEmissionFactorBody = z.object({
  activity_name: z.string().trim().min(2).max(200).optional(),
  kg_co2e_per_unit: z.number().finite().min(0).optional(),
  region: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(500).optional(),
  is_active: z.boolean().optional(),
});

const createKpiTemplateBody = z.object({
  kpi_code: z.string().trim().min(2).max(50),
  kpi_name: z.string().trim().min(2).max(255),
  pillar_code: z.enum(['E', 'S', 'G', 'GEN']),
  unit_of_measurement: z.string().trim().min(1).max(50),
  frequency: z.enum(KPI_FREQUENCY).optional().default('Quarterly'),
  calculation_method: z.string().trim().max(1000).optional(),
  standard_code: z.string().trim().max(30).optional(),
  disclosure_code: z.string().trim().max(60).optional(),
});

module.exports = {
  createOrganisationBody,
  updateOrganisationBody,
  updateOrgStatusBody,
  assignOrgAdminBody,
  createStandardBody,
  updateStandardBody,
  createEmissionFactorBody,
  updateEmissionFactorBody,
  createKpiTemplateBody,
};
