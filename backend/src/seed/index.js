'use strict';

const env = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const logger = require('../utils/logger');
const { seedReferenceData } = require('./seedData');
const { ReportingPeriod, Kpi, KpiRecord, Notification } = require('../models');
const { ROLES, RECORD_STATUS, PERIOD_STATUS } = require('../config/constants');

(async () => {
  await connectDB();
  const includeDemo = process.argv.includes('--demo') || env.NODE_ENV !== 'production';
  const seeded = await seedReferenceData({ includeDemo });

  if (seeded.demo) {
    const demoOrg = seeded.demo.organization;
    const admin = seeded.demo.users[ROLES.ADMIN];
    const ravi = seeded.demo.users[ROLES.DATA_OWNER];
    const meera = seeded.demo.users[ROLES.APPROVER];

    let period = await ReportingPeriod.findOne({
      organization_id: demoOrg._id,
      period_name: 'FY2026 Q1',
    });
    if (!period) {
      period = await ReportingPeriod.create({
        organization_id: demoOrg._id,
        period_name: 'FY2026 Q1',
        period_start_date: new Date('2026-01-01'),
        period_end_date: new Date('2026-12-31'),
        period_status: PERIOD_STATUS.IN_PROGRESS,
      });
    }

    const existingRecords = await KpiRecord.countDocuments({
      reporting_period_id: period._id,
    });
    if (existingRecords === 0 && ravi && meera) {
      const kpis = await Kpi.find({ organization_id: demoOrg._id, is_active: true }).lean();
      await KpiRecord.insertMany(
        kpis.map((k) => ({
          organization_id: demoOrg._id,
          kpi_id: k._id,
          reporting_period_id: period._id,
          data_owner_user_id: ravi._id,
          approver_user_id: meera._id,
          submission_status: RECORD_STATUS.IN_PROGRESS,
        })),
      );
    }

    const existingNotifs = await Notification.countDocuments({
      organization_id: demoOrg._id,
    });
    if (existingNotifs === 0) {
      const seedNotifs = [
        admin && {
          organization_id: demoOrg._id,
          user_id: admin._id,
          type: 'SYSTEM',
          title: 'Welcome to ESG Management Notifications',
          message: 'You will receive alerts here whenever KPIs are assigned, submitted, approved, rejected, or approaching period deadlines.',
          link: `/periods/${period._id}`,
          entity_name: 'reporting_period',
          entity_id: period._id,
        },
        ravi && {
          organization_id: demoOrg._id,
          user_id: ravi._id,
          actor_user_id: admin ? admin._id : null,
          type: 'ASSIGNMENT',
          title: 'Assigned as Data Owner · FY2026 Q1',
          message: 'You have KPI records assigned for FY2026 Q1. Enter actual values and upload evidence before submitting.',
          link: `/my-tasks?period=${period._id}`,
          entity_name: 'reporting_period',
          entity_id: period._id,
        },
        meera && {
          organization_id: demoOrg._id,
          user_id: meera._id,
          actor_user_id: admin ? admin._id : null,
          type: 'ASSIGNMENT',
          title: 'Assigned as Approver · FY2026 Q1',
          message: 'You are assigned as Approver for FY2026 Q1 KPI records. Submitted items will appear in your Approval Queue.',
          link: `/approvals?period=${period._id}`,
          entity_name: 'reporting_period',
          entity_id: period._id,
        },
      ].filter(Boolean);
      if (seedNotifs.length) await Notification.insertMany(seedNotifs);
    }
  }

  logger.info({ includeDemo }, 'Seed completed');
  await disconnectDB();
})().catch((err) => {
  logger.error({ err }, 'Seed failed');
  process.exit(1);
});
