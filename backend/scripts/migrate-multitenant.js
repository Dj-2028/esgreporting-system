'use strict';

/**
 * Backward-compatible, idempotent multi-tenant migration script.
 * Usage:
 *   node scripts/migrate-multitenant.js --dry-run
 *   node scripts/migrate-multitenant.js
 */
const fs = require('fs');
const path = require('path');
const { connectDB, disconnectDB } = require('../src/config/db');
const { ROLES, ORG_STATUS, MEMBERSHIP_STATUS } = require('../src/config/constants');
const {
  Organization,
  OrganisationMembership,
  AppUser,
  Role,
  UserRole,
  Department,
  Kpi,
  ReportingPeriod,
  KpiRecord,
} = require('../src/models');

const isDryRun = process.argv.includes('--dry-run');

async function run() {
  await connectDB();

  const report = {
    dry_run: isDryRun,
    orgs_updated: 0,
    memberships_created: 0,
    admin_roles_migrated: 0,
    orphan_records: {},
  };

  // Backup snapshot before applying migration
  if (!isDryRun) {
    const backupDir = path.resolve(__dirname, '..', 'backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const [orgs, users, roles] = await Promise.all([
      Organization.find({}).lean(),
      AppUser.find({}).select('-password_hash').lean(),
      UserRole.find({}).lean(),
    ]);
    const backupFile = path.join(backupDir, `multitenant-backup-${Date.now()}.json`);
    fs.writeFileSync(backupFile, JSON.stringify({ orgs, users, roles }, null, 2));
    // eslint-disable-next-line no-console
    console.log(`Backup written to ${backupFile}`);
  }

  // 1. Ensure default org fields (status, slug, reporting_settings)
  const orgs = await Organization.find({});
  for (const org of orgs) {
    let changed = false;
    if (!org.status) {
      org.status = org.is_active ? ORG_STATUS.ACTIVE : ORG_STATUS.SUSPENDED;
      changed = true;
    }
    if (!org.slug) {
      org.slug = String(org.organization_code).toLowerCase().replace(/[^a-z0-9-]+/g, '-');
      changed = true;
    }
    if (changed) {
      report.orgs_updated += 1;
      if (!isDryRun) await org.save();
    }
  }

  // 2. Ensure Super Admin & Organisation Admin roles exist
  let orgAdminRole = await Role.findOne({ role_name: ROLES.ORG_ADMIN });
  if (!orgAdminRole && !isDryRun) {
    orgAdminRole = await Role.create({
      role_name: ROLES.ORG_ADMIN,
      role_description: 'Organisation Administrator',
      is_active: true,
    });
  }
  const superAdminExists = await Role.exists({ role_name: ROLES.SUPER_ADMIN });
  if (!superAdminExists && !isDryRun) {
    await Role.create({
      role_name: ROLES.SUPER_ADMIN,
      role_description: 'Central Platform Super Administrator',
      is_active: true,
    });
  }

  // 3. Backfill OrganisationMembership rows from UserRole for all existing users
  const userRoles = await UserRole.find({ is_active: true }).populate('role_id').lean();
  for (const ur of userRoles) {
    if (!ur.role_id) continue;
    const user = await AppUser.findById(ur.user_id).lean();
    if (!user || !user.organization_id) continue;

    const mappedRole = ur.role_id.role_name === ROLES.ADMIN ? ROLES.ORG_ADMIN : ur.role_id.role_name;
    const exists = await OrganisationMembership.exists({
      user_id: user._id,
      organization_id: user.organization_id,
      role: mappedRole,
    });
    if (!exists) {
      report.memberships_created += 1;
      if (ur.role_id.role_name === ROLES.ADMIN) report.admin_roles_migrated += 1;
      if (!isDryRun) {
        await OrganisationMembership.create({
          user_id: user._id,
          organization_id: user.organization_id,
          role: mappedRole,
          status: user.is_active ? MEMBERSHIP_STATUS.ACTIVE : MEMBERSHIP_STATUS.INACTIVE,
          assigned_by_user_id: ur.assigned_by_user_id || user._id,
        });
      }
    }
  }

  // 4. Validate zero orphan records missing organization_id
  for (const [label, Model] of [
    ['departments', Department],
    ['kpis', Kpi],
    ['reporting_periods', ReportingPeriod],
    ['kpi_records', KpiRecord],
    ['users', AppUser],
  ]) {
    report.orphan_records[label] = await Model.countDocuments({
      $or: [{ organization_id: null }, { organization_id: { $exists: false } }],
    });
  }

  // eslint-disable-next-line no-console
  console.log(JSON.stringify(report, null, 2));
  await disconnectDB();
}

run().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Migration failed:', err);
  process.exit(1);
});
