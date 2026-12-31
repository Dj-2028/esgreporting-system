'use strict';

const bcrypt = require('bcrypt');
const request = require('supertest');
const { setupTestApp, clearDatabase, teardown } = require('./helpers');
const { seedReferenceData } = require('../src/seed/seedData');
const { ROLES, ORG_STATUS } = require('../src/config/constants');
const { Organization, AppUser, Role, UserRole, Kpi, EvidenceMapping } = require('../src/models');

let app;
let superToken;
let adminAToken;
let adminBToken;
let ownerAToken;
let orgA;
let kpisA;
let usersA;

const ELEC_CSV = Buffer.from(
  'Field,Value\nDepartment,Operations & Facilities\nDescription,Grid electricity consumption (ENV-01)\nMeasurement,12400 kWh\n',
  'utf8',
);

const MULTI_CSV = Buffer.from(
  'Metric,Value\nElectricity Consumption,12400 kWh\nWater Withdrawal,3200 m3\n',
  'utf8',
);

async function login(email, password = 'DemoPass123') {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.data;
}

beforeAll(async () => {
  app = await setupTestApp();
});

beforeEach(async () => {
  await clearDatabase();
  const seeded = await seedReferenceData({ includeDemo: true });
  orgA = seeded.demo.organization;

  const sysOrg = await Organization.findOne({ organization_code: 'SYSTEM' });
  await Organization.findByIdAndUpdate(sysOrg._id, { $set: { status: ORG_STATUS.ACTIVE, is_active: true } });
  const saRole = await Role.findOne({ role_name: ROLES.SUPER_ADMIN });
  const saUser = await AppUser.create({
    organization_id: sysOrg._id,
    email: 'super@platform.esg',
    display_name: 'Super Admin',
    password_hash: await bcrypt.hash('SuperPass123', 4),
    is_active: true,
  });
  await UserRole.create({ user_id: saUser._id, role_id: saRole._id, is_active: true });

  superToken = (await login('super@platform.esg', 'SuperPass123')).access_token;
  const aLog = await login('admin@demo.esg');
  adminAToken = aLog.access_token;
  const rLog = await login('ravi@demo.esg');
  ownerAToken = rLog.access_token;
  usersA = { admin: aLog.user.id, ravi: rLog.user.id, meera: seeded.demo.users[ROLES.APPROVER]._id };

  const kpiDocs = await Kpi.find({ organization_id: orgA._id }).lean();
  kpisA = Object.fromEntries(kpiDocs.map((k) => [k.kpi_code, String(k._id)]));

  // Create Org B
  await request(app)
    .post('/api/super-admin/organisations')
    .set({ Authorization: `Bearer ${superToken}` })
    .send({
      organization_name: 'Gamma Corp',
      organization_code: 'GAMMA',
      admin: { display_name: 'Gamma Admin', email: 'admin@gamma.esg', password: 'GammaPassword123' },
    });
  adminBToken = (await login('admin@gamma.esg', 'GammaPassword123')).access_token;
});

afterAll(teardown);

async function openPeriodWithKpis(name = 'FY2026 Q1') {
  const p = (
    await request(app)
      .post('/api/v1/periods')
      .set({ Authorization: `Bearer ${adminAToken}` })
      .send({ period_name: name, period_start_date: '2026-01-01', period_end_date: '2026-03-31' })
  ).body.data;
  await request(app)
    .post(`/api/v1/periods/${p._id}/records`)
    .set({ Authorization: `Bearer ${adminAToken}` })
    .send({
      assignments: [
        { kpi_id: kpisA['ENV-01'], data_owner_user_id: usersA.ravi, approver_user_id: usersA.meera },
        { kpi_id: kpisA['ENV-03'], data_owner_user_id: usersA.ravi, approver_user_id: usersA.meera },
      ],
    });
  return p;
}

describe('Reusable Bulk Evidence Mapping Template Library', () => {
  test('CRUD, versioning on approved template edit, duplicate, archive & restore', async () => {
    const createRes = await request(app)
      .post('/api/v1/evidence-management/mapping-templates')
      .set({ Authorization: `Bearer ${adminAToken}` })
      .send({
        template_name: 'Utility Electricity Bill',
        scope: 'Organisation',
        document_type: 'Electricity Bill',
        mapping_rules: [
          { source_column: 'Electricity Consumption', aliases: ['kWh'], kpi_code: 'ENV-01', pillar_code: 'E', unit: 'kWh' },
        ],
      });
    expect(createRes.status).toBe(201);
    const tpl = createRes.body.data;
    expect(tpl.version).toBe(1);
    expect(tpl.is_approved).toBe(true);

    // Updating an approved template MUST bump version instead of mutating v1
    const updateRes = await request(app)
      .patch(`/api/v1/evidence-management/mapping-templates/${tpl._id}`)
      .set({ Authorization: `Bearer ${adminAToken}` })
      .send({ description: 'Updated utility mapping', change_summary: 'Added note' });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.version).toBe(2);
    expect(updateRes.body.data.version_history.length).toBe(2);

    // Duplicate
    const dupRes = await request(app)
      .post(`/api/v1/evidence-management/mapping-templates/${tpl._id}/duplicate`)
      .set({ Authorization: `Bearer ${ownerAToken}` });
    expect(dupRes.status).toBe(201);
    expect(dupRes.body.data.template_name).toContain('(Copy)');

    // Archive blocks applying template
    const archRes = await request(app)
      .post(`/api/v1/evidence-management/mapping-templates/${tpl._id}/archive`)
      .set({ Authorization: `Bearer ${adminAToken}` });
    expect(archRes.status).toBe(200);
    expect(archRes.body.data.status).toBe('Archived');

    const period = await openPeriodWithKpis();
    const batch = (
      await request(app)
        .post('/api/v1/evidence-management/batches')
        .set({ Authorization: `Bearer ${ownerAToken}` })
        .send({ reporting_period_id: period._id })
    ).body.data;

    const applyArchived = await request(app)
      .post(`/api/v1/evidence-management/mapping-templates/${tpl._id}/apply`)
      .set({ Authorization: `Bearer ${ownerAToken}` })
      .send({ batch_id: batch.id });
    expect(applyArchived.status).toBe(409);
    expect(applyArchived.body.error.code).toBe('TEMPLATE_ARCHIVED');

    // Cross-organisation access blocked
    expect(
      (await request(app).get(`/api/v1/evidence-management/mapping-templates/${tpl._id}`).set({ Authorization: `Bearer ${adminBToken}` }))
        .status,
    ).toBe(404);
  });

  test('Global template resolves to org-specific KPIs, maps multiple KPIs from one document, validates units, and logs usage', async () => {
    const period = await openPeriodWithKpis();

    // Super Admin creates Global template with multi-KPI rules
    const globalTpl = (
      await request(app)
        .post('/api/v1/evidence-management/mapping-templates')
        .set({ Authorization: `Bearer ${superToken}` })
        .send({
          template_name: 'Global Multi-Utility Sheet',
          scope: 'Global',
          document_type: 'Electricity Bill',
          mapping_rules: [
            { source_column: 'Electricity', aliases: ['kwh'], kpi_code: 'ENV-01', pillar_code: 'E', unit: 'kWh' },
            { source_column: 'Water', aliases: ['m3'], kpi_code: 'ENV-03', pillar_code: 'E', unit: 'm3' },
            { source_column: 'BadUnit', kpi_code: 'ENV-01', pillar_code: 'E', unit: 'hours' },
          ],
        })
    ).body.data;

    // Org Admin cannot modify Global template
    expect(
      (await request(app).patch(`/api/v1/evidence-management/mapping-templates/${globalTpl._id}`).set({ Authorization: `Bearer ${adminAToken}` }).send({ description: 'Hack' }))
        .status,
    ).toBe(403);

    // Upload batch with single document containing both Electricity and Water
    const batch = (
      await request(app)
        .post('/api/v1/evidence-management/batches')
        .set({ Authorization: `Bearer ${ownerAToken}` })
        .send({ reporting_period_id: period._id })
    ).body.data;
    await request(app)
      .post(`/api/v1/evidence-management/batches/${batch.id}/files?sync=1`)
      .set({ Authorization: `Bearer ${ownerAToken}` })
      .attach('files', MULTI_CSV, 'multi_utility_q1.csv');

    // Recommend templates
    const recs = await request(app)
      .post('/api/v1/evidence-management/mapping-templates/recommend')
      .set({ Authorization: `Bearer ${ownerAToken}` })
      .send({ batch_id: batch.id, headers: ['Electricity', 'Water'] });
    expect(recs.status).toBe(200);
    expect(recs.body.data.length).toBeGreaterThanOrEqual(1);

    // Apply global template
    const applyRes = await request(app)
      .post(`/api/v1/evidence-management/mapping-templates/${globalTpl._id}/apply`)
      .set({ Authorization: `Bearer ${ownerAToken}` })
      .send({ batch_id: batch.id });
    expect(applyRes.status).toBe(200);
    expect(applyRes.body.data.mapped_count).toBe(2);
    expect(applyRes.body.data.errors.length).toBe(1); // BadUnit flagged

    // Usage history logged
    const usage = await request(app)
      .get(`/api/v1/evidence-management/mapping-templates/${globalTpl._id}/usage`)
      .set({ Authorization: `Bearer ${ownerAToken}` });
    expect(usage.status).toBe(200);
    expect(usage.body.data.length).toBe(1);
    expect(usage.body.data[0].mapped_count).toBe(2);
  });

  test('Save as Template from reviewed mapping never stores extracted KPI value', async () => {
    const period = await openPeriodWithKpis();
    const batch = (
      await request(app)
        .post('/api/v1/evidence-management/batches')
        .set({ Authorization: `Bearer ${ownerAToken}` })
        .send({ reporting_period_id: period._id })
    ).body.data;
    const up = await request(app)
      .post(`/api/v1/evidence-management/batches/${batch.id}/files?sync=1`)
      .set({ Authorization: `Bearer ${ownerAToken}` })
      .attach('files', ELEC_CSV, 'elec_q1.csv');
    const docId = up.body.data.results[0].document_id;
    const mapping = await EvidenceMapping.findOne({ document_id: docId, kpi_id: kpisA['ENV-01'] }).lean();

    const saveRes = await request(app)
      .post('/api/v1/evidence-management/mapping-templates/save-from-mapping')
      .set({ Authorization: `Bearer ${ownerAToken}` })
      .send({
        mapping_id: String(mapping._id),
        template_name: 'Saved From Q1 Bill',
        source_column: 'Measurement',
      });
    expect(saveRes.status).toBe(201);
    expect(saveRes.body.data.mapping_rules[0].kpi_code).toBe('ENV-01');
    expect(saveRes.body.data.mapping_rules[0]).not.toHaveProperty('actual_value');
    expect(saveRes.body.data.mapping_rules[0]).not.toHaveProperty('extracted_value');
  });
});
