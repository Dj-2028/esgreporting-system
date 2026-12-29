'use strict';

const express = require('express');
const { z } = require('zod');
const authenticate = require('../middleware/authenticate');
const validate = require('../middleware/validate');
const { objectId } = require('../validators/common.validator');
const { loginLimiter, authLimiter } = require('../middleware/rateLimit');
const authValidator = require('../validators/auth.validator');
const authController = require('../controllers/auth.controller');

const router = express.Router();

const switchOrgBody = z.object({
  organization_id: objectId,
  read_only: z.boolean().optional(),
});

router.post(
  '/register-organization',
  authLimiter,
  validate({ body: authValidator.registerOrganizationBody }),
  authController.registerOrganization,
);

router.post(
  '/login',
  loginLimiter,
  validate({ body: authValidator.loginBody }),
  authController.login,
);

router.post('/refresh', authController.refresh);

router.post('/logout', authenticate, authController.logout);

router.get('/me', authenticate, authController.me);

router.get('/organisations', authenticate, authController.listOrganisations);

router.post(
  '/switch-organisation',
  authenticate,
  validate({ body: switchOrgBody }),
  authController.switchOrganisation,
);

router.post(
  '/change-password',
  authenticate,
  validate({ body: authValidator.changePasswordBody }),
  authController.changePassword,
);

router.post(
  '/forgot-password',
  authLimiter,
  validate({ body: authValidator.forgotPasswordBody }),
  authController.forgotPassword,
);

router.post(
  '/reset-password',
  authLimiter,
  validate({ body: authValidator.resetPasswordBody }),
  authController.resetPassword,
);

module.exports = router;

