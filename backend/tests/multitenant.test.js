'use strict';

const bcrypt = require('bcrypt');
const request = require('supertest');
const { setupTestApp, clearDatabase, teardown } = require('./helpers');
const { seedReferenceData } = require('../src/seed/seedData');
const { ROLES, ORG_STATUS } = require('../src/config/constants');
const { Organization, AppUser, Role, UserRole, Kpi } = require('../src/models');

let app;
let superToken;
let orgA;
let orgB;
let adminAToken;
let adminBToken;
let ownerAToken;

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

  // Create Platform Super Admin
  const sysOrg = await Organization.findOne({ organization_code: 'SYSTEM' });
  const saRole = await Role.findOne({ role_name: ROLES.SUPER_ADMIN });
  const password_hash = await bcrypt.hash('SuperPass123', 4);
  const saUser = await AppUser.create({
    organization_id: sysOrg._id,
    email: 'super@platform.esg',
    display_name: 'Platform Super Admin',
    password_hash,
    is_active: true,
  });
  await UserRole.create({ user_id: saUser._id, role_id: saRole._id, is_active: true });

  // Make SYSTEM active so Super Admin can log in
  await Organization.findByIdAndUpdate(sysOrg._id, { $set: { status: ORG_STATUS.ACTIVE, is_active: true } });

  const saLogin = await login('super@platform.esg', 'SuperPass123');
  superToken = saLogin.access_token;

  orgA = seeded.demo.organization;
  const aLogin = await login('admin@demo.esg');
  adminAToken = aLogin.access_token;
  const ownerLogin = await login('ravi@demo.esg');
  ownerAToken = ownerLogin.access_token;

  // Onboard Org B via Super Admin API
  const createB = await request(app)
    .post('/api/super-admin/organisations')
    .set({ Authorization: `Bearer ${superToken}` })
    .send({
      organization_name: 'Beta Sustainability Ltd',
      organization_code: 'BETA',
      industry: 'Manufacturing',
      country: 'United Kingdom',
      reporting_settings: {
        currency: 'GBP',
        financial_year: 'Apr-Mar',
        reporting_frequency: 'Quarterly',
        emission_factor_source: 'UK DEFRA/DESNZ',
      },
      admin: {
        display_name: 'Beta Admin',
        email: 'admin@beta.esg',
        password: 'BetaPassword123',
      },
    });
  expect(createB.status).toBe(201);
  orgB = createB.body.data.organization;

  const bLogin = await login('admin@beta.esg', 'BetaPassword123');
  adminBToken = bLogin.access_token;
});

afterAll(teardown);

describe('Multi-Organisation ESG Management & Super Admin', () => {
  test('Super Admin can view platform dashboard, list organisations, and access global catalogues', async () => {
    const dash = await request(app)
      .get('/api/super-admin/dashboard')
      .set({ Authorization: `Bearer ${superToken}` });
    expect(dash.status).toBe(200);
    expect(dash.body.data.summary.total_organisations).toBe(2);

    const orgs = await request(app)
      .get('/api/super-admin/organisations')
      .set({ Authorization: `Bearer ${superToken}` });
    expect(orgs.status).toBe(200);
    expect(orgs.body.data.length).toBe(2);

    const stds = await request(app)
      .get('/api/super-admin/standards')
      .set({ Authorization: `Bearer ${superToken}` });
    expect(stds.status).toBe(200);
    const codes = stds.body.data.map((s) => s.standard_code);
    expect(codes).toContain('GRI');
    expect(codes).toContain('BRSR');
    expect(codes).toContain('ESRS');
    expect(codes).toContain('GHG-PROTOCOL');

    const factors = await request(app)
      .get('/api/super-admin/emission-factors')
      .set({ Authorization: `Bearer ${superToken}` });
    expect(factors.status).toBe(200);
    expect(factors.body.data.length).toBeGreaterThanOrEqual(5);
  });

  test('Organisation Admin and Data Owner cannot access Super Admin endpoints', async () => {
    expect(
      (await request(app).get('/api/super-admin/organisations').set({ Authorization: `Bearer ${adminAToken}` })).status,
    ).toBe(403);
    expect(
      (await request(app).get('/api/super-admin/dashboard').set({ Authorization: `Bearer ${ownerAToken}` })).status,
    ).toBe(403);
  });

  test('Complete tenant isolation: Org A cannot see or edit Org B KPIs, and Org B cannot access Org A', async () => {
    const kpiA = await Kpi.findOne({ organization_id: orgA._id }).lean();
    expect(kpiA).toBeTruthy();

    // Org B cannot fetch Org A's KPI
    const crossGet = await request(app)
      .get(`/api/v1/kpis/${kpiA._id}`)
      .set({ Authorization: `Bearer ${adminBToken}` });
    expect(crossGet.status).toBe(404);

    // Org B cannot patch Org A's KPI
    const crossPatch = await request(app)
      .patch(`/api/v1/kpis/${kpiA._id}`)
      .set({ Authorization: `Bearer ${adminBToken}` })
      .send({ kpi_name: 'Hacked KPI' });
    expect(crossPatch.status).toBe(404);
  });

  test('Suspended organisation cannot access tenant APIs', async () => {
    const susp = await request(app)
      .patch(`/api/super-admin/organisations/${orgB._id}/status`)
      .set({ Authorization: `Bearer ${superToken}` })
      .send({ status: 'Suspended', reason: 'Billing review' });
    expect(susp.status).toBe(200);

    const blocked = await request(app)
      .get('/api/v1/kpis')
      .set({ Authorization: `Bearer ${adminBToken}` });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('ORGANISATION_SUSPENDED');
  });

  test('Organisation switching works only for authorised memberships and Super Admin defaults to read-only', async () => {
    // Org A Admin cannot switch into Org B without membership
    const deniedSwitch = await request(app)
      .post('/api/auth/switch-organisation')
      .set({ Authorization: `Bearer ${adminAToken}` })
      .send({ organization_id: String(orgB._id) });
    expect(deniedSwitch.status).toBe(403);

    // Super Admin switches into Org A in read-only mode by default
    const saSwitch = await request(app)
      .post('/api/auth/switch-organisation')
      .set({ Authorization: `Bearer ${superToken}` })
      .send({ organization_id: String(orgA._id) });
    expect(saSwitch.status).toBe(200);
    expect(saSwitch.body.data.user.read_only_context).toBe(true);

    const roToken = saSwitch.body.data.access_token;
    // Read allowed
    expect((await request(app).get('/api/v1/kpis').set({ Authorization: `Bearer ${roToken}` })).status).toBe(200);
    // Mutation blocked in read-only inspection mode
    const writeBlocked = await request(app)
      .post('/api/v1/periods')
      .set({ Authorization: `Bearer ${roToken}` })
      .send({ period_name: 'Blocked', period_start_date: '2026-01-01', period_end_date: '2026-03-31' });
    expect(writeBlocked.status).toBe(403);
    expect(writeBlocked.body.error.code).toBe('READ_ONLY_CONTEXT');
  });

  test('Bulk evidence cannot be uploaded or mapped across organisations', async () => {
    const pA = (
      await request(app)
        .post('/api/v1/periods')
        .set({ Authorization: `Bearer ${adminAToken}` })
        .send({ period_name: 'OrgA P1', period_start_date: '2026-01-01', period_end_date: '2026-03-31' })
    ).body.data;

    // Org B cannot create a batch referencing Org A's period
    const crossBatch = await request(app)
      .post('/api/v1/evidence-management/batches')
      .set({ Authorization: `Bearer ${adminBToken}` })
      .send({ reporting_period_id: pA._id });
    expect(crossBatch.status).toBe(404);
  });

  test('Super Admin can permanently delete an organisation; Org Admin and SYSTEM org deletion are blocked', async () => {
    // Org Admin cannot delete
    const forbidden = await request(app)
      .delete(`/api/super-admin/organisations/${orgB._id}`)
      .set({ Authorization: `Bearer ${adminAToken}` });
    expect(forbidden.status).toBe(403);

    // SYSTEM org cannot be deleted
    const sysOrg = await Organization.findOne({ organization_code: 'SYSTEM' }).lean();
    const sysDelete = await request(app)
      .delete(`/api/super-admin/organisations/${sysOrg._id}`)
      .set({ Authorization: `Bearer ${superToken}` });
    expect(sysDelete.status).toBe(403);

    // Super Admin deletes Org B
    const delRes = await request(app)
      .delete(`/api/super-admin/organisations/${orgB._id}`)
      .set({ Authorization: `Bearer ${superToken}` });
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deleted).toBe(true);
    expect(delRes.body.data.organization_code).toBe('BETA');

    // Org B is removed from list & DB
    expect(await Organization.findById(orgB._id)).toBeNull();
    expect(await AppUser.findOne({ email: 'admin@beta.esg' })).toBeNull();

    // Platform audit log recorded DELETE_ORGANISATION
    const logs = await request(app)
      .get('/api/super-admin/audit-logs?action_name=DELETE_ORGANISATION')
      .set({ Authorization: `Bearer ${superToken}` });
    expect(logs.status).toBe(200);
    expect(logs.body.data.length).toBeGreaterThanOrEqual(1);
  });
});
