'use strict';

const env = require('../config/env');
const { ROLES } = require('../config/constants');
const ApiError = require('../utils/ApiError');

/**
 * Returns middleware that permits the caller only if they hold at least one
 * of the listed roles (backend.md §5.2).
 */
function authorize(...allowedRoles) {
  return function checkRole(req, _res, next) {
    if (!req.user) {
      return next(ApiError.unauthenticated('UNAUTHENTICATED', 'Authentication required'));
    }
    const userRoles = req.user.roles || [];
    // Treat 'Organisation Admin' as equivalent to 'Admin' for backward compatibility
    const effective = new Set(userRoles);
    if (effective.has(ROLES.ORG_ADMIN)) effective.add(ROLES.ADMIN);
    if (effective.has(ROLES.ADMIN)) effective.add(ROLES.ORG_ADMIN);

    const allowed = allowedRoles.some((r) => effective.has(r));
    if (!allowed) {
      return next(ApiError.forbidden('FORBIDDEN', 'You do not have permission to perform this action'));
    }
    return next();
  };
}

/** Requires the Super Admin platform role. */
function requireSuperAdmin(req, _res, next) {
  if (!req.user) {
    return next(ApiError.unauthenticated('UNAUTHENTICATED', 'Authentication required'));
  }
  const roles = req.user.roles || [];
  if (!roles.includes(ROLES.SUPER_ADMIN)) {
    return next(ApiError.forbidden('FORBIDDEN', 'Super Admin role required'));
  }
  return next();
}

/**
 * Checks that the caller is both a Super Admin or an Admin listed in
 * `PLATFORM_ADMIN_EMAILS` — backend.md §7.5.
 */
function requirePlatformAdmin(req, _res, next) {
  if (!req.user) {
    return next(ApiError.unauthenticated('UNAUTHENTICATED', 'Authentication required'));
  }
  const roles = req.user.roles || [];
  if (roles.includes(ROLES.SUPER_ADMIN)) return next();

  const isAdmin = roles.includes(ROLES.ADMIN) || roles.includes(ROLES.ORG_ADMIN);
  if (!isAdmin) {
    return next(ApiError.forbidden('FORBIDDEN', 'Admin role required'));
  }
  if (
    env.PLATFORM_ADMIN_EMAILS.length > 0 &&
    !env.PLATFORM_ADMIN_EMAILS.includes(String(req.user.email).toLowerCase())
  ) {
    return next(
      ApiError.forbidden('FORBIDDEN', 'Only platform administrators may modify global reference data'),
    );
  }
  return next();
}

module.exports = { authorize, requireSuperAdmin, requirePlatformAdmin };

