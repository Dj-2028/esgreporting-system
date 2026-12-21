'use strict';

const request = require('supertest');
const { setupTestApp, clearDatabase, teardown } = require('./helpers');
const { seedReferenceData } = require('../src/seed/seedData');
const { Kpi, Notification } = require('../src/models');
const notification = require('../src/services/notification.service');
const { runReminders } = require('../src/jobs/reminders.job');

let app;
let tokens;
let users;
let kpis;

const PDF = (text = 'bill') =>
  Buffer.from(`%PDF-1.4\n% ${text}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`);

async function login(email) {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: 'DemoPass123' });
  expect(res.status).toBe(200);
  return res.body.data;
}

const as = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

async function openPeriod(name = 'FY2026 Q1', endDate = '2026-03-31') {
  const p = await request(app)
    .post('/api/v1/periods')
    .set(as('admin'))
    .send({ period_name: name, period_start_date: '2026-01-01', period_end_date: endDate });
  expect(p.status).toBe(201);
  const gen = await request(app)
    .post(`/api/v1/periods/${p.body.data._id}/records`)
    .set(as('admin'))
    .send({
      assignments: [
        { kpi_id: kpis['ENV-01'], data_owner_user_id: users.ravi, approver_user_id: users.meera },
      ],
    });
  expect(gen.status).toBe(201);
  const recs = await request(app)
    .get(`/api/v1/records?reporting_period_id=${p.body.data._id}`)
    .set(as('admin'));
  return { periodId: p.body.data._id, rec: recs.body.data[0] };
}

beforeAll(async () => {
  app = await setupTestApp();
});

beforeEach(async () => {
  await clearDatabase();
  notification.clearTestOutbox();
  const seeded = await seedReferenceData({ includeDemo: true });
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
  const kpiDocs = await Kpi.find({ organization_id: seeded.demo.organization._id }).lean();
  kpis = Object.fromEntries(kpiDocs.map((k) => [k.kpi_code, String(k._id)]));
});

afterAll(teardown);

describe('In-app Notifications API & workflow triggers', () => {
  test('requires authentication for /api/v1/notifications', async () => {
    const res = await request(app).get('/api/v1/notifications');
    expect(res.status).toBe(401);
  });

  test('assignment, submit, reject, approve, reopen, and close period create notifications', async () => {
    const { periodId, rec } = await openPeriod();

    // Assignment notifications
    const raviAssign = await request(app).get('/api/v1/notifications').set(as('ravi'));
    expect(raviAssign.status).toBe(200);
    expect(raviAssign.body.data.length).toBe(1);
    expect(raviAssign.body.data[0].type).toBe('ASSIGNMENT');
    expect(raviAssign.body.meta.unread_count).toBe(1);

    const meeraAssign = await request(app).get('/api/v1/notifications/unread-count').set(as('meera'));
    expect(meeraAssign.status).toBe(200);
    expect(meeraAssign.body.data.unread_count).toBe(1);

    // Enter value + upload evidence + submit
    const detail = await request(app).get(`/api/v1/records/${rec.id}`).set(as('ravi'));
    await request(app)
      .patch(`/api/v1/records/${rec.id}`)
      .set(as('ravi'))
      .send({ actual_value: 1200, updated_at: detail.body.data.updated_at });
    await request(app)
      .post(`/api/v1/records/${rec.id}/evidence`)
      .set(as('ravi'))
      .attach('file', PDF('ev1'), 'ev1.pdf');
    expect((await request(app).post(`/api/v1/records/${rec.id}/submit`).set(as('ravi'))).status).toBe(200);

    const meeraAfterSubmit = await request(app)
      .get('/api/v1/notifications?type=SUBMITTED')
      .set(as('meera'));
    expect(meeraAfterSubmit.body.data.length).toBe(1);
    expect(meeraAfterSubmit.body.data[0].link).toBe(`/records/${rec.id}`);

    // Reject
    expect(
      (
        await request(app)
          .post(`/api/v1/records/${rec.id}/reject`)
          .set(as('meera'))
          .send({ comments: 'Bill total does not match entry' })
      ).status,
    ).toBe(200);

    const raviAfterReject = await request(app)
      .get('/api/v1/notifications?type=REJECTED')
      .set(as('ravi'));
    expect(raviAfterReject.body.data.length).toBe(1);
    expect(raviAfterReject.body.data[0].message).toContain('Bill total does not match entry');

    // Resubmit & approve
    expect((await request(app).post(`/api/v1/records/${rec.id}/submit`).set(as('ravi'))).status).toBe(200);
    expect(
      (await request(app).post(`/api/v1/records/${rec.id}/approve`).set(as('meera')).send({ comments: 'Verified' }))
        .status,
    ).toBe(200);

    const raviAfterApprove = await request(app)
      .get('/api/v1/notifications?type=APPROVED')
      .set(as('ravi'));
    expect(raviAfterApprove.body.data.length).toBe(1);

    // Reopen
    expect(
      (
        await request(app)
          .post(`/api/v1/records/${rec.id}/reopen`)
          .set(as('admin'))
          .send({ reason: 'Audit revision needed' })
      ).status,
    ).toBe(200);
    expect(
      (await request(app).get('/api/v1/notifications?type=REOPENED').set(as('ravi'))).body.data.length,
    ).toBe(1);
    expect(
      (await request(app).get('/api/v1/notifications?type=REOPENED').set(as('meera'))).body.data.length,
    ).toBe(1);

    // Close period (force)
    expect(
      (
        await request(app)
          .post(`/api/v1/periods/${periodId}/close`)
          .set(as('admin'))
          .send({ force: true, reason: 'Closing cycle for audit' })
      ).status,
    ).toBe(200);
    expect(
      (await request(app).get('/api/v1/notifications?type=PERIOD_CLOSED').set(as('ravi'))).body.data.length,
    ).toBe(1);
  });

  test('reassign creates REASSIGNMENT notification', async () => {
    const { rec } = await openPeriod();
    const res = await request(app)
      .patch(`/api/v1/records/${rec.id}/assignment`)
      .set(as('admin'))
      .send({ approver_user_id: users.admin });
    expect(res.status).toBe(200);

    const adminNotifs = await request(app)
      .get('/api/v1/notifications?type=REASSIGNMENT')
      .set(as('admin'));
    expect(adminNotifs.body.data.length).toBe(1);
    expect(adminNotifs.body.data[0].link).toBe(`/records/${rec.id}`);
  });

  test('reminder job creates REMINDER notification 7 days before end date', async () => {
    await openPeriod('FY2026 Q1', '2026-03-31');
    const sevenDaysBefore = new Date(Date.UTC(2026, 2, 24));
    const sent = await runReminders(sevenDaysBefore);
    expect(sent).toBeGreaterThanOrEqual(1);

    const raviReminders = await request(app)
      .get('/api/v1/notifications?type=REMINDER')
      .set(as('ravi'));
    expect(raviReminders.body.data.length).toBe(1);
    expect(raviReminders.body.data[0].title).toContain('7 days left');
  });

  test('supports mark read, mark all read, delete, and enforces user ownership', async () => {
    await openPeriod();
    await request(app).post('/api/v1/periods').set(as('admin')).send({
      period_name: 'FY2026 Q2',
      period_start_date: '2026-04-01',
      period_end_date: '2026-06-30',
    });

    const raviNotifs = (await request(app).get('/api/v1/notifications').set(as('ravi'))).body.data;
    const targetId = raviNotifs[0].id;

    // Another user cannot mark read or delete Ravi's notification
    expect((await request(app).patch(`/api/v1/notifications/${targetId}/read`).set(as('meera'))).status).toBe(404);
    expect((await request(app).delete(`/api/v1/notifications/${targetId}`).set(as('meera'))).status).toBe(404);

    // Mark single as read
    const readRes = await request(app).patch(`/api/v1/notifications/${targetId}/read`).set(as('ravi'));
    expect(readRes.status).toBe(200);
    expect(readRes.body.data.is_read).toBe(true);
    expect((await request(app).get('/api/v1/notifications/unread-count').set(as('ravi'))).body.data.unread_count).toBe(0);

    // Create another unread notification for Meera and mark all read
    const meeraUnread = await Notification.create({
      organization_id: (await Notification.findById(targetId)).organization_id,
      user_id: users.meera,
      type: 'SYSTEM',
      title: 'Test alert',
      message: 'Hello Meera',
    });
    expect(meeraUnread).toBeTruthy();

    const markAll = await request(app).post('/api/v1/notifications/read-all').set(as('meera'));
    expect(markAll.status).toBe(200);
    expect(markAll.body.data.modified_count).toBe(2);

    // Filter read=false returns empty
    const unreadList = await request(app).get('/api/v1/notifications?is_read=false').set(as('meera'));
    expect(unreadList.body.data.length).toBe(0);

    // Delete notification
    expect((await request(app).delete(`/api/v1/notifications/${targetId}`).set(as('ravi'))).status).toBe(204);
    expect((await request(app).get('/api/v1/notifications').set(as('ravi'))).body.data.length).toBe(0);
  });
});
