'use strict';

/**
 * Securely creates or updates the initial Platform Super Admin from env vars.
 * Never hardcode production credentials in source code.
 *
 * Required env vars:
 *   SUPER_ADMIN_EMAIL
 *   SUPER_ADMIN_PASSWORD (10+ chars, upper, lower, digit)
 *   SUPER_ADMIN_NAME (optional)
 */
const bcrypt = require('bcrypt');
const env = require('../src/config/env');
const { connectDB, disconnectDB } = require('../src/config/db');
const { ROLES, ORG_STATUS } = require('../src/config/constants');
const { Organization, AppUser, Role, UserRole } = require('../src/models');

async function run() {
  const email = String(env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(env.SUPER_ADMIN_PASSWORD || '');
  const displayName = String(env.SUPER_ADMIN_NAME || 'Platform Super Admin').trim();

  if (!email || !password || password.length < 10) {
    // eslint-disable-next-line no-console
    console.error('Set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD (min 10 chars) in environment.');
    process.exit(1);
  }

  await connectDB();

  const sysOrg = await Organization.findOneAndUpdate(
    { organization_code: 'SYSTEM' },
    {
      $setOnInsert: {
        organization_name: 'ESG Platform System',
        organization_code: 'SYSTEM',
        status: ORG_STATUS.ACTIVE,
        is_active: true,
      },
    },
    { upsert: true, new: true },
  );

  const superRole = await Role.findOneAndUpdate(
    { role_name: ROLES.SUPER_ADMIN },
    {
      $setOnInsert: {
        role_name: ROLES.SUPER_ADMIN,
        role_description: 'Central Platform Super Administrator',
        is_active: true,
      },
    },
    { upsert: true, new: true },
  );

  const password_hash = await bcrypt.hash(password, env.BCRYPT_COST);
  const user = await AppUser.findOneAndUpdate(
    { email },
    {
      $set: {
        display_name: displayName,
        password_hash,
        is_active: true,
        must_change_password: false,
      },
      $setOnInsert: {
        organization_id: sysOrg._id,
        email,
      },
    },
    { upsert: true, new: true },
  );

  await UserRole.findOneAndUpdate(
    { user_id: user._id, role_id: superRole._id, is_active: true },
    {
      $setOnInsert: {
        user_id: user._id,
        role_id: superRole._id,
        assigned_by_user_id: user._id,
        is_active: true,
      },
    },
    { upsert: true, new: true },
  );

  // eslint-disable-next-line no-console
  console.log(`Super Admin ready: ${email}`);
  await disconnectDB();
}

run().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Failed to create Super Admin:', err);
  process.exit(1);
});
