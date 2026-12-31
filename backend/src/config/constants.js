'use strict';

/** Shared enums (prd.md §4, §8; workflow.md §6, §10; backend.md §7.9). */

const ROLES = Object.freeze({
  SUPER_ADMIN: 'Super Admin',
  ADMIN: 'Admin',
  ORG_ADMIN: 'Organisation Admin',
  DATA_OWNER: 'Data Owner',
  APPROVER: 'Approver',
  VIEWER: 'Viewer',
});

const ORG_STATUS = Object.freeze({
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  ARCHIVED: 'Archived',
});

const MEMBERSHIP_STATUS = Object.freeze({
  ACTIVE: 'Active',
  INVITED: 'Invited',
  SUSPENDED: 'Suspended',
  INACTIVE: 'Inactive',
});

const STANDARD_CATEGORIES = Object.freeze([
  'reporting_standard',
  'methodology',
]);

const EMISSION_FACTOR_SOURCES = Object.freeze([
  'UK DEFRA/DESNZ',
  'US EPA',
  'US EPA eGRID',
  'Indian CEA',
  'IPCC',
]);

const RECORD_STATUS = Object.freeze({
  IN_PROGRESS: 'In Progress',
  READY_FOR_APPROVAL: 'Ready for Approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
});

const PERIOD_STATUS = Object.freeze({
  IN_PROGRESS: 'In Progress',
  CLOSED: 'Closed',
});

const APPROVAL_STATUS = Object.freeze({
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
});

const KPI_FREQUENCY = Object.freeze(['Monthly', 'Quarterly', 'Annual']);

const PILLAR_CODES = Object.freeze(['E', 'S', 'G', 'GEN']);

const AUDIT_ACTIONS = Object.freeze([
  'CREATE',
  'UPDATE',
  'DEACTIVATE',
  'REACTIVATE',
  'LOGIN',
  'LOGIN_FAILED',
  'ASSIGN_ROLE',
  'REVOKE_ROLE',
  'UPLOAD_EVIDENCE',
  'REMOVE_EVIDENCE',
  'SUBMIT',
  'APPROVE',
  'REJECT',
  'REOPEN',
  'CLOSE_PERIOD',
  'EXPORT',
  'REASSIGN',
  'BULK_UPLOAD_INITIATED',
  'CLASSIFY_DOCUMENT',
  'EXTRACT_DOCUMENT',
  'SUGGEST_MAPPING',
  'MODIFY_MAPPING',
  'CONFIRM_MAPPING',
  'REJECT_MAPPING',
  'ATTACH_EVIDENCE',
  'DUPLICATE_DETECTED',
  'PROCESSING_FAILED',
  'ORG_STATUS_CHANGE',
  'ORG_SWITCH',
  'GLOBAL_STANDARD_UPDATE',
  'EMISSION_FACTOR_UPDATE',
  'SUPER_ADMIN_ACCESS',
  'EVIDENCE_ACCESS',
  'DELETE_ORGANISATION',
  'TEMPLATE_CREATE',
  'TEMPLATE_UPDATE',
  'TEMPLATE_VERSION',
  'TEMPLATE_ARCHIVE',
  'TEMPLATE_APPROVE',
  'TEMPLATE_APPLY',
]);

const ALLOWED_EVIDENCE_MIME = Object.freeze([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const EVIDENCE_DOCUMENT_TYPES = Object.freeze([
  'Electricity Bill',
  'Water Bill',
  'Fuel Consumption Record',
  'Waste Management Report',
  'Employee Training Record',
  'Health and Safety Report',
  'Compliance Certificate',
  'Financial and Procurement Document',
  'Other Supporting Evidence',
]);

const MAPPING_STATUS = Object.freeze({
  PROCESSING: 'Processing',
  SUGGESTED: 'Suggested',
  REVIEW_REQUIRED: 'Review Required',
  CONFIRMED: 'Confirmed',
  UNMAPPED: 'Unmapped',
  DUPLICATE: 'Duplicate',
  FAILED: 'Failed',
  REJECTED: 'Rejected',
});

const MAPPING_METHODS = Object.freeze([
  'exact_code',
  'template',
  'saved_template',
  'rule_based',
  'ai_assisted',
  'manual',
]);

const TEMPLATE_SCOPES = Object.freeze(['Global', 'Organisation', 'Department']);

const TEMPLATE_STATUS = Object.freeze({
  DRAFT: 'Draft',
  ACTIVE: 'Active',
  ARCHIVED: 'Archived',
});

const TEMPLATE_DATA_TYPES = Object.freeze(['number', 'percentage', 'currency', 'string', 'date', 'boolean']);

const BATCH_STATUS = Object.freeze({
  PENDING: 'Pending',
  PROCESSING: 'Processing',
  COMPLETED: 'Completed',
  COMPLETED_WITH_ERRORS: 'Completed with Errors',
  FAILED: 'Failed',
});

const JOB_STATUS = Object.freeze({
  QUEUED: 'Queued',
  PROCESSING: 'Processing',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
});

const PAGINATION = Object.freeze({ DEFAULT_LIMIT: 20, MAX_LIMIT: 100 });

const SYSTEM_USER_EMAIL = 'system@esg.local';

const NOTIFICATION_TYPES = Object.freeze([
  'ASSIGNMENT',
  'REASSIGNMENT',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'REOPENED',
  'PERIOD_CLOSED',
  'REMINDER',
  'SYSTEM',
]);

module.exports = {
  ROLES,
  ORG_STATUS,
  MEMBERSHIP_STATUS,
  STANDARD_CATEGORIES,
  EMISSION_FACTOR_SOURCES,
  RECORD_STATUS,
  PERIOD_STATUS,
  APPROVAL_STATUS,
  KPI_FREQUENCY,
  PILLAR_CODES,
  AUDIT_ACTIONS,
  ALLOWED_EVIDENCE_MIME,
  EVIDENCE_DOCUMENT_TYPES,
  MAPPING_STATUS,
  MAPPING_METHODS,
  TEMPLATE_SCOPES,
  TEMPLATE_STATUS,
  TEMPLATE_DATA_TYPES,
  BATCH_STATUS,
  JOB_STATUS,
  PAGINATION,
  SYSTEM_USER_EMAIL,
  NOTIFICATION_TYPES,
};

