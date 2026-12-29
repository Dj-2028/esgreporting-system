'use strict';

const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { ROLES, ORG_STATUS, MEMBERSHIP_STATUS } = require('../config/constants');
const ApiError = require('../utils/ApiError');
const { AppUser, Organization, OrganisationMembership } = require('../models');

/**
 * Verifies the Bearer access token, validates active user, active organisation
 * (status === Active / is_active), and active membership. Supports explicit
 * Super Admin org context switching (read-only by default).
 */
async function authenticate(req, _res, next) {
  try {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw ApiError.unauthenticated('UNAUTHENTICATED', 'Authentication required');
    }

    let payload;
    try {
      payload = jwt.verify(token, env.JWT_ACCESS_SECRET);
    } catch (err) {
      if (err && err.name === 'TokenExpiredError') {
        throw ApiError.unauthenticated('TOKEN_EXPIRED', 'Access token has expired');
      }
      throw ApiError.unauthenticated('UNAUTHENTICATED', 'Invalid access token');
    }

    const user = await AppUser.findById(payload.sub).lean();
    if (!user) {
      throw ApiError.unauthenticated('UNAUTHENTICATED', 'User not found');
    }
    if (!user.is_active) {
      throw ApiError.forbidden('ACCOUNT_DISABLED', 'User account is deactivated');
    }

    const tokenRoles = Array.isArray(payload.roles) ? payload.roles : [];
    const isSuperAdmin = tokenRoles.includes(ROLES.SUPER_ADMIN);
    const activeOrgId = payload.org || user.organization_id;
    const readOnlyContext = Boolean(payload.ro);

    const org = await Organization.findById(activeOrgId).lean();
    if (!org) {
      throw ApiError.forbidden('ACCOUNT_DISABLED', 'Organisation not found');
    }

    // Super Admins can still access platform routes even if an inspected org is suspended,
    // but tenant users (and non-Super-Admin memberships) are strictly blocked.
    if (!isSuperAdmin) {
      if (!org.is_active || org.status === ORG_STATUS.SUSPENDED || org.status === ORG_STATUS.ARCHIVED) {
        throw ApiError.forbidden(
          'ORGANISATION_SUSPENDED',
          org.status === ORG_STATUS.ARCHIVED
            ? 'Organisation is archived'
            : 'Organisation is suspended or deactivated',
        );
      }

      // If switching to a different org than the user's primary org, verify active membership
      if (String(org._id) !== String(user.organization_id)) {
        const mem = await OrganisationMembership.findOne({
          user_id: user._id,
          organization_id: org._id,
          status: MEMBERSHIP_STATUS.ACTIVE,
        }).lean();
        if (!mem) {
          throw ApiError.forbidden('FORBIDDEN', 'You do not have an active membership in this organisation');
        }
      } else {
        // Also reject if primary org membership exists and is explicitly suspended/inactive
        const mem = await OrganisationMembership.findOne({
          user_id: user._id,
          organization_id: org._id,
        }).lean();
        if (mem && mem.status !== MEMBERSHIP_STATUS.ACTIVE) {
          throw ApiError.forbidden('MEMBERSHIP_INACTIVE', 'Your membership in this organisation is not active');
        }
      }
    }

    req.user = {
      id: String(user._id),
      _id: user._id,
      email: user.email,
      display_name: user.display_name,
      organization_id: org._id,
      primary_organization_id: user.organization_id,
      department_id: user.department_id,
      roles: tokenRoles,
      is_super_admin: isSuperAdmin,
      read_only_context: readOnlyContext,
      must_change_password: Boolean(user.must_change_password),
    };

    // Enforce read-only mode when Super Admin switched into a tenant context
    const isSuperAdminRoute =
      req.originalUrl.startsWith('/api/v1/super-admin') ||
      req.originalUrl.startsWith('/api/super-admin') ||
      req.originalUrl.startsWith('/api/v1/auth') ||
      req.originalUrl.startsWith('/api/auth');
    if (
      readOnlyContext &&
      !isSuperAdminRoute &&
      ['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)
    ) {
      throw ApiError.forbidden(
        'READ_ONLY_CONTEXT',
        'Super Admin organisation context is read-only by default',
      );
    }

    next();
  } catch (err) {
    next(err);
  }
}

module.exports = authenticate;
