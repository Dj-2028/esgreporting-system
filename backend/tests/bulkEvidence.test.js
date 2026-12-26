'use strict';

const request = require('supertest');
const { setupTestApp, clearDatabase, teardown } = require('./helpers');
const { seedReferenceData } = require('../src/seed/seedData');
const { Kpi, Evidence, AuditLog, EvidenceDocument, EvidenceMapping } = require('../src/models');

let app;
let tokens;
let users;
let kpis;
let orgId;

const as = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

const ELEC_CSV = Buffer.from(
  'Field,Value\nDepartment,Operations & Facilities\nInvoice No,INV-2026-001\nBilling Period,2026-01-01 to 2026-03-31\nDescription,Grid electricity consumption (ENV-01)\nMeasurement,12400 kWh\n',
  'utf8',
);

const WATER_CSV = Buffer.from(
  'Field,Value\nDepartment,Operations & Facilities\nBill No,WTR-2026-09\nDescription,Water withdrawal report\nMeasurement,3200 m3\n',
  'utf8',
);

const AMBIGUOUS_CSV = Buffer.from('Notes,Comment\nNote,General meeting minutes without metrics\n', 'utf8');

async function login(email) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: 'DemoPass123' });
  expect(res.status).toBe(200);
  return res.body.data;
}

async function setupPeriod(name = 'FY2026 Q1') {
  const p = await request(app)
    .post('/api/v1/periods')
    .set(as('admin'))
    .send({ period_name: name, period_start_date: '2026-01-01', period_end_date: '2026-03-31' });
  expect(p.status).toBe(201);
  const gen = await request(app)
    .post(`/api/v1/periods/${p.body.data._id}/records`)
    .set(as('admin'))
    .send({
      assignments: [
        { kpi_id: kpis['ENV-01'], data_owner_user_id: users.ravi, approver_user_id: users.meera },
        { kpi_id: kpis['ENV-04'], data_owner_user_id: users.admin, approver_user_id: users.meera },
      ],
    });
  expect(gen.status).toBe(201);
  const recs = await request(app)
    .get(`/api/v1/records?reporting_period_id=${p.body.data._id}`)
    .set(as('admin'));
  const byCode = Object.fromEntries(recs.body.data.map((r) => [r.kpi.kpi_code, r]));
  return { periodId: p.body.data._id, periodName: name, env01: byCode['ENV-01'], env04: byCode['ENV-04'] };
}

beforeAll(async () => {
  app = await setupTestApp();
});

beforeEach(async () => {
  await clearDatabase();
  const seeded = await seedReferenceData({ includeDemo: true });
  orgId = seeded.demo.organization._id;
  const s = await Promise.all(
    ['admin@demo.esg', 'ravi@demo.esg', 'meera@demo.esg', 'vikram@demo.esg'].map(login),
  );
  tokens = {
    admin: s[0].access_token,
    ravi: s[1].access_token,
    meera: s[2].access_token,
    vikram: s[3].access_token,
  };
  users = {
    admin: s[0].user.id,
    ravi: s[1].user.id,
    meera: s[2].user.id,
    vikram: s[3].user.id,
  };
  const kpiDocs = await Kpi.find({ organization_id: orgId }).lean();
  kpis = Object.fromEntries(kpiDocs.map((k) => [k.kpi_code, String(k._id)]));
});

afterAll(teardown);

describe('Bulk Evidence Upload & Intelligent KPI Mapping', () => {
  test('enforces role-based permissions on uploads and viewer restrictions', async () => {
    const { periodId } = await setupPeriod();

    // Viewer and Approver cannot create upload batches
    expect(
      (await request(app).post('/api/v1/evidence-management/batches').set(as('vikram')).send({ reporting_period_id: periodId }))
        .status,
    ).toBe(403);
    expect(
      (await request(app).post('/api/v1/evidence-management/batches').set(as('meera')).send({ reporting_period_id: periodId }))
        .status,
    ).toBe(403);
    // Data Owner can create batch
    const batchRes = await request(app)
      .post('/api/v1/evidence-management/batches')
      .set(as('ravi'))
      .send({ reporting_period_id: periodId });
    expect(batchRes.status).toBe(201);
    expect(batchRes.body.data.batch_code).toMatch(/^EVB-/);
  });

  test('uploads multiple files, classifies, extracts, detects duplicates, and handles unsupported files', async () => {
    const { periodId } = await setupPeriod();
    const batch = (
      await request(app)
        .post('/api/v1/evidence-management/batches')
        .set(as('ravi'))
        .send({ reporting_period_id: periodId })
    ).body.data;

    // Batch with valid electricity CSV, duplicate electricity CSV, ambiguous CSV, and invalid executable
    const uploadRes = await request(app)
      .post(`/api/v1/evidence-management/batches/${batch.id}/files?sync=1`)
      .set(as('ravi'))
      .attach('files', ELEC_CSV, 'electricity_bill_q1.csv')
      .attach('files', ELEC_CSV, 'electricity_bill_copy.csv')
      .attach('files', AMBIGUOUS_CSV, 'notes.csv')
      .attach('files', Buffer.from('MZfakeexe'), 'bad.exe');

    expect(uploadRes.status).toBe(201);
    const byName = Object.fromEntries(uploadRes.body.data.results.map((r) => [r.file_name, r]));
    expect(byName['electricity_bill_q1.csv'].status).toBe('queued');
    expect(byName['electricity_bill_copy.csv'].status).toBe('duplicate');
    expect(byName['bad.exe'].status).toBe('failed');

    // Verify extraction, classification & exact KPI code mapping
    const detail = (
      await request(app)
        .get(`/api/v1/evidence-management/documents/${byName['electricity_bill_q1.csv'].document_id}`)
        .set(as('ravi'))
    ).body.data;

    expect(detail.document_type).toBe('Electricity Bill');
    expect(detail.extracted_data.measurement_value).toBe(12400);
    expect(detail.extracted_data.unit).toBe('kWh');
    expect(detail.extracted_data.reference_number).toBe('INV-2026-001');
    expect(detail.mappings.length).toBeGreaterThanOrEqual(1);
    expect(detail.mappings[0].kpi.kpi_code).toBe('ENV-01');
    expect(detail.mappings[0].confidence_score).toBeGreaterThanOrEqual(0.75);

    // Duplicate reuses the exact same physical storage key
    const origDoc = await EvidenceDocument.findById(byName['electricity_bill_q1.csv'].document_id).lean();
    const dupDoc = await EvidenceDocument.findById(byName['electricity_bill_copy.csv'].document_id).lean();
    expect(dupDoc.is_duplicate).toBe(true);
    expect(dupDoc.storage_key).toBe(origDoc.storage_key);

    // Ambiguous document marks missing fields as unavailable (never fabricated)
    const notesDetail = (
      await request(app)
        .get(`/api/v1/evidence-management/documents/${byName['notes.csv'].document_id}`)
        .set(as('ravi'))
    ).body.data;
    expect(notesDetail.extracted_data.measurement_value).toBeNull();
    expect(notesDetail.extracted_data.unavailable_fields).toContain('measurement_value');

    // Audit trail captures lifecycle events
    const actions = (await AuditLog.find({ organization_id: orgId }).distinct('action_name')).sort();
    expect(actions).toContain('BULK_UPLOAD_INITIATED');
    expect(actions).toContain('CLASSIFY_DOCUMENT');
    expect(actions).toContain('EXTRACT_DOCUMENT');
    expect(actions).toContain('DUPLICATE_DETECTED');
  });

  test('confirming mapping attaches evidence idempotently without auto-approving or overwriting actual_value', async () => {
    const { periodId, env01, env04 } = await setupPeriod();
    const batch = (
      await request(app)
        .post('/api/v1/evidence-management/batches')
        .set(as('ravi'))
        .send({ reporting_period_id: periodId })
    ).body.data;

    const up = await request(app)
      .post(`/api/v1/evidence-management/batches/${batch.id}/files?sync=1`)
      .set(as('ravi'))
      .attach('files', ELEC_CSV, 'electricity_q1.csv');
    const docId = up.body.data.results[0].document_id;
    const mapping = (await EvidenceMapping.findOne({ document_id: docId, kpi_id: kpis['ENV-01'] }).lean());

    // Data Owner confirms own mapping
    const conf1 = await request(app)
      .post(`/api/v1/evidence-management/mappings/${mapping._id}/confirm`)
      .set(as('ravi'))
      .send({});
    expect(conf1.status).toBe(200);
    expect(conf1.body.data.idempotent).toBe(false);

    // Repeating confirmation is idempotent (no duplicate Evidence row)
    const conf2 = await request(app)
      .post(`/api/v1/evidence-management/mappings/${mapping._id}/confirm`)
      .set(as('ravi'))
      .send({});
    expect(conf2.status).toBe(200);
    expect(conf2.body.data.idempotent).toBe(true);
    expect(await Evidence.countDocuments({ kpi_record_id: env01.id, is_active: true })).toBe(1);

    // KPI record shows suggested value but actual_value is NOT overwritten or auto-approved
    const recAfter = (await request(app).get(`/api/v1/records/${env01.id}`).set(as('ravi'))).body.data;
    expect(recAfter.actual_value).toBeNull();
    expect(recAfter.submission_status).toBe('In Progress');
    expect(recAfter.suggested_values.length).toBe(1);
    expect(recAfter.suggested_values[0].extracted_value).toBe(12400);

    // Data Owner cannot assign/confirm evidence onto someone else's KPI record (ENV-04 owned by Admin)
    const unauthAssign = await request(app)
      .post('/api/v1/evidence-management/mappings/manual-assign')
      .set(as('ravi'))
      .send({ document_ids: [docId], kpi_record_id: env04.id });
    expect(unauthAssign.status).toBe(403);

    // Viewer cannot see unapproved record's evidence yet
    const viewerRepoBefore = await request(app).get('/api/v1/evidence-management/repository').set(as('vikram'));
    expect(viewerRepoBefore.status).toBe(200);
    expect(
      (await request(app).get(`/api/v1/evidence-management/documents/${docId}/download`).set(as('vikram'))).status,
    ).toBe(404);

    // Complete normal submission + approval workflow
    await request(app)
      .patch(`/api/v1/records/${env01.id}`)
      .set(as('ravi'))
      .send({ actual_value: 12400, updated_at: recAfter.updated_at });
    expect((await request(app).post(`/api/v1/records/${env01.id}/submit`).set(as('ravi'))).status).toBe(200);
    expect(
      (await request(app).post(`/api/v1/records/${env01.id}/approve`).set(as('meera')).send({ comments: 'Verified' }))
        .status,
    ).toBe(200);

    // Now Viewer can download the approved evidence document
    expect(
      (await request(app).get(`/api/v1/evidence-management/documents/${docId}/download`).set(as('vikram'))).status,
    ).toBe(200);
  });

  test('template download and row-level validation report invalid KPI codes and unauthorised assignments', async () => {
    const { periodId, periodName } = await setupPeriod();

    // Download CSV & XLSX templates
    const csvTpl = await request(app).get('/api/v1/evidence-management/templates/mapping?format=csv').set(as('ravi'));
    expect(csvTpl.status).toBe(200);
    expect(csvTpl.text).toContain('Evidence File Name,KPI Code');

    const xlsxTpl = await request(app).get('/api/v1/evidence-management/templates/mapping?format=xlsx').set(as('ravi'));
    expect(xlsxTpl.status).toBe(200);

    const batch = (
      await request(app)
        .post('/api/v1/evidence-management/batches')
        .set(as('ravi'))
        .send({ reporting_period_id: periodId })
    ).body.data;
    await request(app)
      .post(`/api/v1/evidence-management/batches/${batch.id}/files?sync=1`)
      .set(as('ravi'))
      .attach('files', ELEC_CSV, 'elec.csv')
      .attach('files', WATER_CSV, 'water.csv');

    const mappingCsv = Buffer.from(
      [
        'Evidence File Name,KPI Code,Reporting Period,Department,Actual Value,Unit,Remarks',
        `elec.csv,ENV-01,${periodName},Operations & Facilities,12400,kWh,Valid row`,
        `elec.csv,BAD-CODE,${periodName},Operations & Facilities,100,kWh,Invalid KPI code`,
        `water.csv,ENV-04,${periodName},Operations & Facilities,3200,m3,Unauthorised owner`,
      ].join('\n'),
      'utf8',
    );

    const tplRes = await request(app)
      .post(`/api/v1/evidence-management/batches/${batch.id}/template`)
      .set(as('ravi'))
      .attach('template', mappingCsv, 'mapping.csv');

    expect(tplRes.status).toBe(200);
    expect(tplRes.body.data.valid_count).toBe(1);
    expect(tplRes.body.data.error_count).toBe(2);
    expect(tplRes.body.data.error_rows[0].errors.join(' ')).toMatch(/Invalid KPI code/i);
    expect(tplRes.body.data.error_rows[1].errors.join(' ')).toMatch(/Not authorised/i);
  });

  test('blocks bulk uploads into closed reporting periods', async () => {
    const { periodId } = await setupPeriod('Closed Period');
    const closeRes = await request(app)
      .post(`/api/v1/periods/${periodId}/close`)
      .set(as('admin'))
      .send({ force: true, reason: 'Closing period for test' });
    expect(closeRes.status).toBe(200);

    const res = await request(app)
      .post('/api/v1/evidence-management/batches')
      .set(as('admin'))
      .send({ reporting_period_id: periodId });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PERIOD_CLOSED');
  });

  test('analytics endpoint returns summary counts and ESG pillar coverage', async () => {
    const { periodId } = await setupPeriod();
    const res = await request(app)
      .get(`/api/v1/evidence-management/analytics?reporting_period_id=${periodId}`)
      .set(as('admin'));
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('total_documents');
    expect(res.body.data).toHaveProperty('coverage_by_pillar');
    expect(Array.isArray(res.body.data.coverage_by_pillar)).toBe(true);
  });
});
