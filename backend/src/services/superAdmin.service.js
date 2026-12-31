'use strict';

const bcrypt = require('bcrypt');
const env = require('../config/env');
const {
  ROLES,
  ORG_STATUS,
  MEMBERSHIP_STATUS,
  RECORD_STATUS,
  PERIOD_STATUS,
} = require('../config/constants');
const ApiError = require('../utils/ApiError');
const withTransaction = require('../utils/withTransaction');
const { parsePagination, buildMeta, searchRegex } = require('../utils/pagination');
const { randomToken } = require('../utils/hash');
const audit = require('./audit.service');
const notification = require('./notification.service');
const {
  Organization,
  OrganisationMembership,
  BusinessUnit,
  Facility,
  Department,
  AppUser,
  Role,
  UserRole,
  EsgPillar,
  EsgStandard,
  StandardDisclosure,
  KpiTemplate,
  Kpi,
  KpiStandardDisclosure,
  ReportingPeriod,
  KpiRecord,
  Evidence,
  EvidenceBatch,
  EvidenceDocument,
  EvidenceMapping,
  EvidenceProcessingJob,
  Approval,
  Notification,
  RefreshToken,
  PasswordResetToken,
  EmissionFactor,
  AuditLog,
} = require('../models');

async function ensureRole(roleName, description = '', session = null) {
  let doc = await Role.findOne({ role_name: roleName }).session(session);
  if (!doc) {
    const [created] = await Role.create(
      [{ role_name: roleName, role_description: description, is_active: true }],
      session ? { session } : {},
    );
    doc = created;
  }
  return doc;
}

// ---------------------------------------------------------------------------
// Platform Dashboard
// ---------------------------------------------------------------------------

async function getDashboard() {
  const [
    totalOrgs,
    activeOrgs,
    suspendedOrgs,
    archivedOrgs,
    totalUsers,
    activePeriods,
    pendingApprovals,
    orgs,
    recentActivity,
  ] = await Promise.all([
    Organization.countDocuments({ organization_code: { $ne: 'SYSTEM' } }),
    Organization.countDocuments({ organization_code: { $ne: 'SYSTEM' }, status: ORG_STATUS.ACTIVE }),
    Organization.countDocuments({ organization_code: { $ne: 'SYSTEM' }, status: ORG_STATUS.SUSPENDED }),
    Organization.countDocuments({ organization_code: { $ne: 'SYSTEM' }, status: ORG_STATUS.ARCHIVED }),
    AppUser.countDocuments({ email: { $ne: 'system@esg.local' }, is_active: true }),
    ReportingPeriod.countDocuments({ period_status: PERIOD_STATUS.IN_PROGRESS }),
    KpiRecord.countDocuments({ submission_status: RECORD_STATUS.READY_FOR_APPROVAL }),
    Organization.find({ organization_code: { $ne: 'SYSTEM' } })
      .sort({ created_at: -1 })
      .limit(20)
      .lean(),
    AuditLog.find({})
      .sort({ created_at: -1 })
      .limit(15)
      .populate('user_id', 'display_name email')
      .populate('organization_id', 'organization_name organization_code')
      .lean(),
  ]);

  const orgIds = orgs.map((o) => o._id);
  const [recordStats, userCounts] = await Promise.all([
    KpiRecord.aggregate([
      { $match: { organization_id: { $in: orgIds } } },
      {
        $group: {
          _id: '$organization_id',
          total: { $sum: 1 },
          approved: {
            $sum: { $cond: [{ $eq: ['$submission_status', RECORD_STATUS.APPROVED] }, 1, 0] },
          },
          pending: {
            $sum: { $cond: [{ $eq: ['$submission_status', RECORD_STATUS.READY_FOR_APPROVAL] }, 1, 0] },
          },
        },
      },
    ]),
    AppUser.aggregate([
      { $match: { organization_id: { $in: orgIds }, is_active: true } },
      { $group: { _id: '$organization_id', count: { $sum: 1 } } },
    ]),
  ]);

  const statsMap = new Map(recordStats.map((s) => [String(s._id), s]));
  const userMap = new Map(userCounts.map((u) => [String(u._id), u.count]));

  const organisation_progress = orgs.map((o) => {
    const st = statsMap.get(String(o._id)) || { total: 0, approved: 0, pending: 0 };
    return {
      id: String(o._id),
      organization_name: o.organization_name,
      organization_code: o.organization_code,
      status: o.status || (o.is_active ? ORG_STATUS.ACTIVE : ORG_STATUS.SUSPENDED),
      users_count: userMap.get(String(o._id)) || 0,
      total_records: st.total,
      approved_records: st.approved,
      pending_approvals: st.pending,
      completion_pct: st.total > 0 ? Math.round((st.approved / st.total) * 100) : 0,
    };
  });

  return {
    summary: {
      total_organisations: totalOrgs,
      active_organisations: activeOrgs,
      suspended_organisations: suspendedOrgs,
      archived_organisations: archivedOrgs,
      total_users: totalUsers,
      active_reporting_periods: activePeriods,
      pending_approvals: pendingApprovals,
    },
    organisation_progress,
    recent_activity: recentActivity.map((a) => ({
      id: String(a._id),
      action_name: a.action_name,
      entity_name: a.entity_name,
      created_at: a.created_at,
      user: a.user_id ? { id: String(a.user_id._id), display_name: a.user_id.display_name, email: a.user_id.email } : null,
      organization: a.organization_id
        ? { id: String(a.organization_id._id), organization_name: a.organization_id.organization_name, organization_code: a.organization_id.organization_code }
        : null,
    })),
  };
}

// ---------------------------------------------------------------------------
// Organisations CRUD & Onboarding
// ---------------------------------------------------------------------------

async function listOrganisations(query = {}) {
  const { page, limit, skip, sort } = parsePagination(query, {
    defaultSort: '-created_at',
    allowedSort: ['organization_name', 'organization_code', 'status', 'created_at', 'industry', 'country'],
  });
  const filter = { organization_code: { $ne: 'SYSTEM' } };
  if (query.status) filter.status = query.status;
  if (query.industry) filter.industry = searchRegex(query.industry);
  if (query.country) filter.country = searchRegex(query.country);
  const rx = searchRegex(query.q);
  if (rx) {
    filter.$or = [{ organization_name: rx }, { organization_code: rx }, { industry: rx }, { country: rx }];
  }

  const [rows, total] = await Promise.all([
    Organization.find(filter).sort(sort).skip(skip).limit(limit).populate('selected_standards', 'standard_code standard_name').lean(),
    Organization.countDocuments(filter),
  ]);

  const orgIds = rows.map((r) => r._id);
  const [userCounts, recStats, adminMemberships] = await Promise.all([
    AppUser.aggregate([
      { $match: { organization_id: { $in: orgIds }, is_active: true } },
      { $group: { _id: '$organization_id', count: { $sum: 1 } } },
    ]),
    KpiRecord.aggregate([
      { $match: { organization_id: { $in: orgIds } } },
      {
        $group: {
          _id: '$organization_id',
          total: { $sum: 1 },
          approved: { $sum: { $cond: [{ $eq: ['$submission_status', RECORD_STATUS.APPROVED] }, 1, 0] } },
        },
      },
    ]),
    OrganisationMembership.find({
      organization_id: { $in: orgIds },
      role: { $in: [ROLES.ORG_ADMIN, ROLES.ADMIN] },
      status: MEMBERSHIP_STATUS.ACTIVE,
    })
      .populate('user_id', 'display_name email')
      .lean(),
  ]);

  const uMap = new Map(userCounts.map((u) => [String(u._id), u.count]));
  const rMap = new Map(recStats.map((r) => [String(r._id), r]));
  const aMap = new Map();
  for (const m of adminMemberships) {
    const key = String(m.organization_id);
    if (!aMap.has(key) && m.user_id) {
      aMap.set(key, { id: String(m.user_id._id), display_name: m.user_id.display_name, email: m.user_id.email });
    }
  }

  const data = rows.map((o) => {
    const rs = rMap.get(String(o._id)) || { total: 0, approved: 0 };
    return {
      ...o,
      id: String(o._id),
      status: o.status || (o.is_active ? ORG_STATUS.ACTIVE : ORG_STATUS.SUSPENDED),
      users_count: uMap.get(String(o._id)) || 0,
      admin: aMap.get(String(o._id)) || null,
      reporting_progress_pct: rs.total > 0 ? Math.round((rs.approved / rs.total) * 100) : 0,
      total_records: rs.total,
      approved_records: rs.approved,
    };
  });

  return { data, meta: buildMeta({ page, limit }, total) };
}

async function createOrganisation(actor, body) {
  const result = await withTransaction(async (session) => {
    const dupOrg = await Organization.findOne({
      $or: [
        { organization_code: body.organization_code },
        { organization_name: body.organization_name },
      ],
    })
      .session(session)
      .lean();
    if (dupOrg) {
      const field = dupOrg.organization_code === body.organization_code ? 'organization_code' : 'organization_name';
      throw ApiError.conflict('DUPLICATE', `Organisation ${field} already exists`, [{ field, message: 'Already in use' }]);
    }

    const [org] = await Organization.create(
      [
        {
          organization_name: body.organization_name,
          organization_code: body.organization_code,
          industry: body.industry || '',
          country: body.country || '',
          registration_number: body.registration_number || '',
          address: body.address || '',
          website: body.website || '',
          logo: body.logo || '',
          status: ORG_STATUS.ACTIVE,
          is_active: true,
          reporting_settings: body.reporting_settings || {},
          selected_standards: body.selected_standards || [],
          created_by: actor._id,
        },
      ],
      { session },
    );

    // Create default department for the organisation
    const [defaultDept] = await Department.create(
      [
        {
          organization_id: org._id,
          department_name: 'Sustainability & Compliance',
          department_code: 'SUS',
          is_active: true,
        },
      ],
      { session },
    );

    // Initialise KPI templates if requested
    if (Array.isArray(body.kpi_template_ids) && body.kpi_template_ids.length > 0) {
      const templates = await KpiTemplate.find({
        _id: { $in: body.kpi_template_ids },
        is_active: true,
      })
        .session(session)
        .lean();
      const pillars = await EsgPillar.find({}).session(session).lean();
      const pillarByCode = new Map(pillars.map((p) => [p.pillar_code, p._id]));
      for (const tpl of templates) {
        const pid = pillarByCode.get(tpl.pillar_code);
        if (!pid) continue;
        const [kpi] = await Kpi.create(
          [
            {
              organization_id: org._id,
              esg_pillar_id: pid,
              kpi_code: tpl.kpi_code,
              kpi_name: tpl.kpi_name,
              unit_of_measurement: tpl.unit_of_measurement,
              calculation_method: tpl.calculation_method,
              frequency: tpl.frequency,
              is_active: true,
            },
          ],
          { session },
        );
        if (tpl.disclosure_code) {
          const disc = await StandardDisclosure.findOne({ disclosure_code: tpl.disclosure_code })
            .session(session)
            .lean();
          if (disc) {
            await KpiStandardDisclosure.create(
              [{ kpi_id: kpi._id, standard_disclosure_id: disc._id }],
              { session },
            );
          }
        }
      }
    }

    // Create or assign Organisation Admin if provided
    let adminInfo = null;
    if (body.admin && body.admin.email) {
      const email = String(body.admin.email).trim().toLowerCase();
      let adminUser = await AppUser.findOne({ email }).session(session);
      let tempPassword = null;

      if (!adminUser) {
        tempPassword = body.admin.password || `${randomToken(8)}A1`;
        const password_hash = await bcrypt.hash(tempPassword, env.BCRYPT_COST);
        const [createdUser] = await AppUser.create(
          [
            {
              organization_id: org._id,
              department_id: defaultDept._id,
              email,
              display_name: body.admin.display_name || email.split('@')[0],
              password_hash,
              must_change_password: !body.admin.password,
              is_active: true,
            },
          ],
          { session },
        );
        adminUser = createdUser;
      }

      const orgAdminRole = await ensureRole(ROLES.ORG_ADMIN, 'Organisation Administrator', session);
      const legacyAdminRole = await ensureRole(ROLES.ADMIN, 'Sustainability lead / system owner', session);

      await OrganisationMembership.findOneAndUpdate(
        { user_id: adminUser._id, organization_id: org._id, role: ROLES.ORG_ADMIN },
        {
          $set: {
            status: MEMBERSHIP_STATUS.ACTIVE,
            designation: body.admin.designation || 'Organisation Admin',
            assigned_by_user_id: actor._id,
          },
        },
        { upsert: true, new: true, session },
      );

      if (String(adminUser.organization_id) === String(org._id)) {
        await UserRole.findOneAndUpdate(
          { user_id: adminUser._id, role_id: legacyAdminRole._id, is_active: true },
          { $setOnInsert: { user_id: adminUser._id, role_id: legacyAdminRole._id, assigned_by_user_id: actor._id, is_active: true } },
          { upsert: true, new: true, session },
        );
        await UserRole.findOneAndUpdate(
          { user_id: adminUser._id, role_id: orgAdminRole._id, is_active: true },
          { $setOnInsert: { user_id: adminUser._id, role_id: orgAdminRole._id, assigned_by_user_id: actor._id, is_active: true } },
          { upsert: true, new: true, session },
        );
      }

      adminInfo = {
        id: String(adminUser._id),
        email: adminUser.email,
        display_name: adminUser.display_name,
        tempPassword,
      };
    }

    await audit.log({
      session,
      user_id: actor.id,
      organization_id: org._id,
      entity_name: 'organization',
      record_id: org._id,
      action_name: 'CREATE',
      updated_value: {
        organization_name: org.organization_name,
        organization_code: org.organization_code,
        industry: org.industry,
        country: org.country,
      },
    });

    return { organization: org.toJSON(), admin: adminInfo };
  });

  if (result.admin && result.admin.tempPassword) {
    await notification.sendAccountCreatedEmail({
      email: result.admin.email,
      display_name: result.admin.display_name,
      tempPassword: result.admin.tempPassword,
    });
  }

  return {
    organization: result.organization,
    admin: result.admin
      ? { id: result.admin.id, email: result.admin.email, display_name: result.admin.display_name }
      : null,
  };
}

async function getOrganisation(actor, id) {
  const org = await Organization.findById(id)
    .populate('selected_standards', 'standard_code standard_name category version_label')
    .lean();
  if (!org) throw ApiError.notFound('Organisation not found');

  const [memberships, deptCount, buCount, facilityCount, kpiCount, periods] = await Promise.all([
    OrganisationMembership.find({ organization_id: org._id })
      .populate('user_id', 'display_name email is_active last_login_at')
      .lean(),
    Department.countDocuments({ organization_id: org._id, is_active: true }),
    BusinessUnit.countDocuments({ organization_id: org._id, is_active: true }),
    Facility.countDocuments({ organization_id: org._id, is_active: true }),
    Kpi.countDocuments({ organization_id: org._id, is_active: true }),
    ReportingPeriod.find({ organization_id: org._id }).sort({ period_start_date: -1 }).limit(10).lean(),
  ]);

  await audit.log({
    user_id: actor.id,
    organization_id: org._id,
    entity_name: 'organization',
    record_id: org._id,
    action_name: 'SUPER_ADMIN_ACCESS',
    updated_value: { view: 'organisation_details' },
  });

  return {
    ...org,
    id: String(org._id),
    status: org.status || (org.is_active ? ORG_STATUS.ACTIVE : ORG_STATUS.SUSPENDED),
    counts: {
      members: memberships.length,
      departments: deptCount,
      business_units: buCount,
      facilities: facilityCount,
      kpis: kpiCount,
      periods: periods.length,
    },
    members: memberships.map((m) => ({
      id: String(m._id),
      role: m.role,
      designation: m.designation,
      status: m.status,
      assigned_at: m.assigned_at,
      user: m.user_id
        ? {
            id: String(m.user_id._id),
            display_name: m.user_id.display_name,
            email: m.user_id.email,
            is_active: m.user_id.is_active,
          }
        : null,
    })),
    periods,
  };
}

async function updateOrganisation(actor, id, body) {
  const org = await Organization.findById(id);
  if (!org) throw ApiError.notFound('Organisation not found');

  const prev = {
    organization_name: org.organization_name,
    industry: org.industry,
    country: org.country,
    status: org.status,
  };

  for (const field of [
    'organization_name',
    'industry',
    'country',
    'registration_number',
    'address',
    'website',
    'logo',
    'selected_standards',
  ]) {
    if (body[field] !== undefined) org[field] = body[field];
  }
  if (body.reporting_settings) {
    org.reporting_settings = { ...(org.reporting_settings?.toObject?.() || org.reporting_settings || {}), ...body.reporting_settings };
  }
  await org.save();

  await audit.log({
    user_id: actor.id,
    organization_id: org._id,
    entity_name: 'organization',
    record_id: org._id,
    action_name: 'UPDATE',
    previous_value: prev,
    updated_value: { organization_name: org.organization_name, industry: org.industry, country: org.country },
  });

  return org.toJSON();
}

async function updateOrganisationStatus(actor, id, { status, reason = '' }) {
  const org = await Organization.findById(id);
  if (!org) throw ApiError.notFound('Organisation not found');
  if (org.organization_code === 'SYSTEM') {
    throw ApiError.forbidden('FORBIDDEN', 'System organisation cannot be modified');
  }

  const prevStatus = org.status || (org.is_active ? ORG_STATUS.ACTIVE : ORG_STATUS.SUSPENDED);
  org.status = status;
  org.is_active = status === ORG_STATUS.ACTIVE;
  await org.save();

  await audit.log({
    user_id: actor.id,
    organization_id: org._id,
    entity_name: 'organization',
    record_id: org._id,
    action_name: 'ORG_STATUS_CHANGE',
    previous_value: { status: prevStatus },
    updated_value: { status, reason },
  });

  return org.toJSON();
}

async function deleteOrganisation(actor, id) {
  const org = await Organization.findById(id).lean();
  if (!org) throw ApiError.notFound('Organisation not found');
  if (org.organization_code === 'SYSTEM') {
    throw ApiError.forbidden('FORBIDDEN', 'System organisation cannot be deleted');
  }

  const orgId = org._id;
  const [kpiIds, recordIds, primaryUsers] = await Promise.all([
    Kpi.find({ organization_id: orgId }).distinct('_id'),
    KpiRecord.find({ organization_id: orgId }).distinct('_id'),
    AppUser.find({
      organization_id: orgId,
      email: { $ne: 'system@esg.local' },
    })
      .select('_id')
      .lean(),
  ]);
  const primaryUserIds = primaryUsers.map((u) => u._id);

  // Exclude Super Admin accounts from deletion just in case
  const superAdminRole = await Role.findOne({ role_name: ROLES.SUPER_ADMIN }).select('_id').lean();
  const protectedUserIds = superAdminRole
    ? await UserRole.find({ role_id: superAdminRole._id, is_active: true }).distinct('user_id')
    : [];
  const protectedSet = new Set(protectedUserIds.map(String));
  const deletableUserIds = primaryUserIds.filter((uid) => !protectedSet.has(String(uid)));

  await Promise.all([
    EvidenceMapping.deleteMany({ organization_id: orgId }),
    EvidenceProcessingJob.deleteMany({ organization_id: orgId }),
    EvidenceDocument.deleteMany({ organization_id: orgId }),
    EvidenceBatch.deleteMany({ organization_id: orgId }),
    recordIds.length ? Evidence.deleteMany({ kpi_record_id: { $in: recordIds } }) : null,
    recordIds.length ? Approval.deleteMany({ kpi_record_id: { $in: recordIds } }) : null,
    KpiRecord.deleteMany({ organization_id: orgId }),
    ReportingPeriod.deleteMany({ organization_id: orgId }),
    kpiIds.length ? KpiStandardDisclosure.deleteMany({ kpi_id: { $in: kpiIds } }) : null,
    Kpi.deleteMany({ organization_id: orgId }),
    Department.deleteMany({ organization_id: orgId }),
    Facility.deleteMany({ organization_id: orgId }),
    BusinessUnit.deleteMany({ organization_id: orgId }),
    Notification.deleteMany({ organization_id: orgId }),
    OrganisationMembership.deleteMany({ organization_id: orgId }),
    deletableUserIds.length ? UserRole.deleteMany({ user_id: { $in: deletableUserIds } }) : null,
    deletableUserIds.length ? RefreshToken.deleteMany({ user_id: { $in: deletableUserIds } }) : null,
    deletableUserIds.length ? PasswordResetToken.deleteMany({ user_id: { $in: deletableUserIds } }) : null,
    deletableUserIds.length ? AppUser.deleteMany({ _id: { $in: deletableUserIds } }) : null,
  ]);

  await Organization.deleteOne({ _id: orgId });

  await audit.log({
    user_id: actor.id,
    organization_id: actor.organization_id,
    entity_name: 'organization',
    record_id: orgId,
    action_name: 'DELETE_ORGANISATION',
    previous_value: {
      organization_name: org.organization_name,
      organization_code: org.organization_code,
      status: org.status,
      deleted_users: deletableUserIds.length,
      deleted_kpis: kpiIds.length,
      deleted_records: recordIds.length,
    },
    updated_value: { deleted: true },
  });

  return {
    deleted: true,
    organization_id: String(orgId),
    organization_name: org.organization_name,
    organization_code: org.organization_code,
  };
}

async function assignOrganisationAdmin(actor, orgId, body) {
  const org = await Organization.findById(orgId).lean();
  if (!org) throw ApiError.notFound('Organisation not found');

  const email = String(body.email).trim().toLowerCase();
  let user = await AppUser.findOne({ email });
  let tempPassword = null;

  if (!user) {
    tempPassword = body.password || `${randomToken(8)}A1`;
    const password_hash = await bcrypt.hash(tempPassword, env.BCRYPT_COST);
    user = await AppUser.create({
      organization_id: org._id,
      email,
      display_name: body.display_name || email.split('@')[0],
      password_hash,
      must_change_password: !body.password,
      is_active: true,
    });
  }

  const membership = await OrganisationMembership.findOneAndUpdate(
    { user_id: user._id, organization_id: org._id, role: ROLES.ORG_ADMIN },
    {
      $set: {
        status: MEMBERSHIP_STATUS.ACTIVE,
        designation: body.designation || 'Organisation Admin',
        assigned_by_user_id: actor._id,
      },
    },
    { upsert: true, new: true },
  );

  // Also ensure UserRole for compatibility if primary org
  if (String(user.organization_id) === String(org._id)) {
    const adminRole = await ensureRole(ROLES.ADMIN, 'Sustainability lead / system owner');
    const orgAdminRole = await ensureRole(ROLES.ORG_ADMIN, 'Organisation Administrator');
    for (const r of [adminRole, orgAdminRole]) {
      await UserRole.findOneAndUpdate(
        { user_id: user._id, role_id: r._id, is_active: true },
        { $setOnInsert: { user_id: user._id, role_id: r._id, assigned_by_user_id: actor._id, is_active: true } },
        { upsert: true, new: true },
      );
    }
  }

  await audit.log({
    user_id: actor.id,
    organization_id: org._id,
    entity_name: 'organisation_membership',
    record_id: membership._id,
    action_name: 'ASSIGN_ROLE',
    updated_value: { user_email: user.email, role: ROLES.ORG_ADMIN, organization_id: String(org._id) },
  });

  if (tempPassword) {
    await notification.sendAccountCreatedEmail({
      email: user.email,
      display_name: user.display_name,
      tempPassword,
    });
  }

  return {
    membership: membership.toJSON(),
    user: { id: String(user._id), email: user.email, display_name: user.display_name },
  };
}

// ---------------------------------------------------------------------------
// Platform Audit Logs
// ---------------------------------------------------------------------------

async function listAuditLogs(query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultSort: '-created_at' });
  const filter = {};
  if (query.organization_id) filter.organization_id = query.organization_id;
  if (query.action_name) filter.action_name = query.action_name;
  if (query.entity_name) filter.entity_name = query.entity_name;

  const [rows, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ created_at: -1 })
      .skip(skip)
      .limit(limit)
      .populate('user_id', 'display_name email')
      .populate('organization_id', 'organization_name organization_code')
      .lean(),
    AuditLog.countDocuments(filter),
  ]);

  return {
    data: rows.map((r) => ({
      id: String(r._id),
      action_name: r.action_name,
      entity_name: r.entity_name,
      record_id: String(r.record_id),
      previous_value: r.previous_value,
      updated_value: r.updated_value,
      created_at: r.created_at,
      user: r.user_id ? { id: String(r.user_id._id), display_name: r.user_id.display_name, email: r.user_id.email } : null,
      organization: r.organization_id
        ? { id: String(r.organization_id._id), organization_name: r.organization_id.organization_name, organization_code: r.organization_id.organization_code }
        : null,
    })),
    meta: buildMeta({ page, limit }, total),
  };
}

// ---------------------------------------------------------------------------
// Global ESG Standards, Emission Factors & KPI Templates
// ---------------------------------------------------------------------------

async function listGlobalStandards(query = {}) {
  const filter = {};
  if (query.category) filter.category = query.category;
  if (query.is_active !== undefined) filter.is_active = query.is_active === 'true';
  return EsgStandard.find(filter).sort({ category: 1, standard_code: 1 }).lean();
}

async function createGlobalStandard(actor, body) {
  const dup = await EsgStandard.findOne({ standard_code: body.standard_code.toUpperCase() }).lean();
  if (dup) throw ApiError.conflict('DUPLICATE', 'Standard code already exists');
  const doc = await EsgStandard.create({ ...body, standard_code: body.standard_code.toUpperCase() });
  await audit.log({
    user_id: actor.id,
    organization_id: actor.organization_id,
    entity_name: 'esg_standard',
    record_id: doc._id,
    action_name: 'GLOBAL_STANDARD_UPDATE',
    updated_value: { action: 'create', standard_code: doc.standard_code, version_label: doc.version_label },
  });
  return doc.toJSON();
}

async function updateGlobalStandard(actor, id, body) {
  const doc = await EsgStandard.findById(id);
  if (!doc) throw ApiError.notFound('Standard not found');
  const prev = { version_label: doc.version_label, is_active: doc.is_active };
  for (const k of ['standard_name', 'category', 'version_label', 'issuing_body', 'description', 'is_active']) {
    if (body[k] !== undefined) doc[k] = body[k];
  }
  if (body.version_label && body.version_label !== prev.version_label) {
    doc.version_number = (doc.version_number || 1) + 1;
  }
  await doc.save();
  await audit.log({
    user_id: actor.id,
    organization_id: actor.organization_id,
    entity_name: 'esg_standard',
    record_id: doc._id,
    action_name: 'GLOBAL_STANDARD_UPDATE',
    previous_value: prev,
    updated_value: { version_label: doc.version_label, version_number: doc.version_number, is_active: doc.is_active },
  });
  return doc.toJSON();
}

async function listEmissionFactors(query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultSort: 'source' });
  const filter = {};
  if (query.source) filter.source = query.source;
  if (query.scope) filter.scope = query.scope;
  if (query.version) filter.version = query.version;
  const rx = searchRegex(query.q);
  if (rx) filter.$or = [{ activity_name: rx }, { factor_code: rx }, { category: rx }, { region: rx }];

  const [rows, total] = await Promise.all([
    EmissionFactor.find(filter).sort({ source: 1, factor_code: 1, effective_year: -1 }).skip(skip).limit(limit).lean(),
    EmissionFactor.countDocuments(filter),
  ]);
  return { data: rows, meta: buildMeta({ page, limit }, total) };
}

async function createEmissionFactor(actor, body) {
  const doc = await EmissionFactor.create({ ...body, factor_code: body.factor_code.toUpperCase(), created_by: actor._id });
  await audit.log({
    user_id: actor.id,
    organization_id: actor.organization_id,
    entity_name: 'emission_factor',
    record_id: doc._id,
    action_name: 'EMISSION_FACTOR_UPDATE',
    updated_value: { source: doc.source, factor_code: doc.factor_code, version: doc.version, kg_co2e_per_unit: doc.kg_co2e_per_unit },
  });
  return doc.toJSON();
}

async function updateEmissionFactor(actor, id, body) {
  const doc = await EmissionFactor.findById(id);
  if (!doc) throw ApiError.notFound('Emission factor not found');
  const prev = { kg_co2e_per_unit: doc.kg_co2e_per_unit, is_active: doc.is_active };
  for (const k of ['activity_name', 'kg_co2e_per_unit', 'region', 'notes', 'is_active']) {
    if (body[k] !== undefined) doc[k] = body[k];
  }
  await doc.save();
  await audit.log({
    user_id: actor.id,
    organization_id: actor.organization_id,
    entity_name: 'emission_factor',
    record_id: doc._id,
    action_name: 'EMISSION_FACTOR_UPDATE',
    previous_value: prev,
    updated_value: { kg_co2e_per_unit: doc.kg_co2e_per_unit, is_active: doc.is_active },
  });
  return doc.toJSON();
}

async function listKpiTemplates() {
  return KpiTemplate.find({ is_active: true }).sort({ pillar_code: 1, kpi_code: 1 }).lean();
}

async function createKpiTemplate(actor, body) {
  const doc = await KpiTemplate.create({ ...body, kpi_code: body.kpi_code.toUpperCase() });
  await audit.log({
    user_id: actor.id,
    organization_id: actor.organization_id,
    entity_name: 'kpi_template',
    record_id: doc._id,
    action_name: 'CREATE',
    updated_value: { kpi_code: doc.kpi_code, kpi_name: doc.kpi_name },
  });
  return doc.toJSON();
}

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
