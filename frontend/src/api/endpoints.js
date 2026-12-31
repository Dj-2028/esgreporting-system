import { apiClient } from './client.js';

const unwrap = (res) => res.data.data;
const unwrapList = (res) => res.data;

async function withNetworkRetry(fn, { retries = 4, delayMs = 8000 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (err?.response || attempt === retries) throw err;
      await new Promise((resolve) => {
        setTimeout(resolve, delayMs * (attempt + 1));
      });
    }
  }
  throw lastErr;
}

export const healthApi = {
  ping: () => withNetworkRetry(() => apiClient.get('/health')),
};

export const authApi = {
  registerOrganization: (body) => apiClient.post('/auth/register-organization', body).then(unwrap),
  login: (body) => withNetworkRetry(() => apiClient.post('/auth/login', body).then(unwrap)),
  refresh: () => apiClient.post('/auth/refresh').then(unwrap),
  logout: () => apiClient.post('/auth/logout'),
  me: () => apiClient.get('/auth/me').then(unwrap),
  listOrganisations: () => apiClient.get('/auth/organisations').then(unwrap),
  switchOrganisation: (body) => apiClient.post('/auth/switch-organisation', body).then(unwrap),
  changePassword: (body) => apiClient.post('/auth/change-password', body),
  forgotPassword: (body) => apiClient.post('/auth/forgot-password', body).then(unwrap),
  resetPassword: (body) => apiClient.post('/auth/reset-password', body),
};

export const masterApi = {
  getOrganization: () => apiClient.get('/organizations/current').then(unwrap),
  patchOrganization: (body) => apiClient.patch('/organizations/current', body).then(unwrap),

  listDepartments: (params) => apiClient.get('/departments', { params }).then(unwrapList),
  createDepartment: (body) => apiClient.post('/departments', body).then(unwrap),
  patchDepartment: (id, body) => apiClient.patch(`/departments/${id}`, body).then(unwrap),

  listUsers: (params) => apiClient.get('/users', { params }).then(unwrapList),
  createUser: (body) => apiClient.post('/users', body).then(unwrap),
  patchUser: (id, body) => apiClient.patch(`/users/${id}`, body).then(unwrap),
  assignRole: (userId, role_id) =>
    apiClient.post(`/users/${userId}/roles`, { role_id }).then(unwrap),
  revokeRole: (userId, userRoleId) => apiClient.delete(`/users/${userId}/roles/${userRoleId}`),
  listRoles: () => apiClient.get('/roles').then(unwrap),

  listPillars: () => apiClient.get('/pillars').then(unwrap),
  patchPillar: (id, body) => apiClient.patch(`/pillars/${id}`, body).then(unwrap),

  listStandards: (params) => apiClient.get('/standards', { params }).then(unwrap),
  createStandard: (body) => apiClient.post('/standards', body).then(unwrap),
  patchStandard: (id, body) => apiClient.patch(`/standards/${id}`, body).then(unwrap),
  putStandardPillars: (id, esg_pillar_ids) =>
    apiClient.put(`/standards/${id}/pillars`, { esg_pillar_ids }).then(unwrap),

  listDisclosures: (standardId, params) =>
    apiClient.get(`/standards/${standardId}/disclosures`, { params }).then(unwrapList),
  createDisclosure: (standardId, body) =>
    apiClient.post(`/standards/${standardId}/disclosures`, body).then(unwrap),
  patchDisclosure: (id, body) => apiClient.patch(`/disclosures/${id}`, body).then(unwrap),
  deleteDisclosure: (id) => apiClient.delete(`/disclosures/${id}`),

  listKpis: (params) => apiClient.get('/kpis', { params }).then(unwrapList),
  createKpi: (body) => apiClient.post('/kpis', body).then(unwrap),
  getKpi: (id) => apiClient.get(`/kpis/${id}`).then(unwrap),
  patchKpi: (id, body) => apiClient.patch(`/kpis/${id}`, body).then(unwrap),
  putKpiDisclosures: (id, standard_disclosure_ids) =>
    apiClient.put(`/kpis/${id}/disclosures`, { standard_disclosure_ids }).then(unwrap),
};

export const cycleApi = {
  listPeriods: (params) => apiClient.get('/periods', { params }).then(unwrapList),
  createPeriod: (body) => apiClient.post('/periods', body).then(unwrap),
  getPeriod: (id) => apiClient.get(`/periods/${id}`).then(unwrap),
  patchPeriod: (id, body) => apiClient.patch(`/periods/${id}`, body).then(unwrap),
  generateRecords: (id, body) => apiClient.post(`/periods/${id}/records`, body).then(unwrap),
  closePeriod: (id, body) => apiClient.post(`/periods/${id}/close`, body).then(unwrap),

  listRecords: (params) => apiClient.get('/records', { params }).then(unwrapList),
  getRecord: (id) => apiClient.get(`/records/${id}`).then(unwrap),
  patchRecordValues: (id, body) => apiClient.patch(`/records/${id}`, body).then(unwrap),
  reassignRecord: (id, body) => apiClient.patch(`/records/${id}/assignment`, body).then(unwrap),
  submitRecord: (id) => apiClient.post(`/records/${id}/submit`).then(unwrap),
  approveRecord: (id, body) => apiClient.post(`/records/${id}/approve`, body).then(unwrap),
  rejectRecord: (id, body) => apiClient.post(`/records/${id}/reject`, body).then(unwrap),
  reopenRecord: (id, body) => apiClient.post(`/records/${id}/reopen`, body).then(unwrap),
  listRecordApprovals: (id) => apiClient.get(`/records/${id}/approvals`).then(unwrap),
  listRecordHistory: (id) => apiClient.get(`/records/${id}/history`).then(unwrap),

  uploadEvidence: (recordId, file) => {
    const form = new FormData();
    form.append('file', file);
    return apiClient
      .post(`/records/${recordId}/evidence`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      .then(unwrap);
  },
  listEvidence: (recordId) => apiClient.get(`/records/${recordId}/evidence`).then(unwrap),
  downloadEvidenceBlob: (evidenceId, inline = false) =>
    apiClient.get(`/evidence/${evidenceId}/download`, {
      params: inline ? { inline: 1 } : {},
      responseType: 'blob',
    }),
  deleteEvidence: (evidenceId) => apiClient.delete(`/evidence/${evidenceId}`),

  getDashboard: (params) => apiClient.get('/dashboard', { params }).then(unwrap),

  getPillarTotals: (params) => apiClient.get('/reports/pillar-totals', { params }).then(unwrap),
  getContentIndex: (params) => apiClient.get('/reports/content-index', { params }).then(unwrap),
  getKpiTrend: (params) => apiClient.get('/reports/kpi-trend', { params }).then(unwrap),
  exportReportBlob: (params) =>
    apiClient.get('/reports/export', { params, responseType: 'blob' }),

  listAuditLogs: (params) => apiClient.get('/audit-logs', { params }).then(unwrapList),
  calcEmissions: (body) => apiClient.post('/tools/emissions-calc', body).then(unwrap),
};

export const notificationsApi = {
  list: (params) => apiClient.get('/notifications', { params }).then(unwrapList),
  unreadCount: () => apiClient.get('/notifications/unread-count').then(unwrap),
  markRead: (id) => apiClient.patch(`/notifications/${id}/read`).then(unwrap),
  markAllRead: () => apiClient.post('/notifications/read-all').then(unwrap),
  remove: (id) => apiClient.delete(`/notifications/${id}`),
};

export const evidenceMgmtApi = {
  getAnalytics: (params) => apiClient.get('/evidence-management/analytics', { params }).then(unwrap),
  listBatches: (params) => apiClient.get('/evidence-management/batches', { params }).then(unwrapList),
  createBatch: (body) => apiClient.post('/evidence-management/batches', body).then(unwrap),
  getBatch: (id) => apiClient.get(`/evidence-management/batches/${id}`).then(unwrap),
  uploadBatchFiles: (batchId, files, onUploadProgress) => {
    const form = new FormData();
    files.forEach((file) => form.append('files', file));
    return apiClient
      .post(`/evidence-management/batches/${batchId}/files`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress,
      })
      .then(unwrap);
  },
  retryBatchFailures: (batchId) =>
    apiClient.post(`/evidence-management/batches/${batchId}/retry-failed`).then(unwrap),

  downloadTemplateBlob: (params) =>
    apiClient.get('/evidence-management/templates/mapping', { params, responseType: 'blob' }),
  uploadTemplate: (batchId, file) => {
    const form = new FormData();
    form.append('template', file);
    return apiClient
      .post(`/evidence-management/batches/${batchId}/template`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      .then(unwrap);
  },

  listMappings: (params) => apiClient.get('/evidence-management/mappings', { params }).then(unwrapList),
  listRepository: (params) =>
    apiClient.get('/evidence-management/repository', { params }).then(unwrapList),
  getDocument: (id) => apiClient.get(`/evidence-management/documents/${id}`).then(unwrap),
  downloadDocumentBlob: (id, inline = false) =>
    apiClient.get(`/evidence-management/documents/${id}/download`, {
      params: inline ? { inline: 1 } : {},
      responseType: 'blob',
    }),
  retryDocument: (id) => apiClient.post(`/evidence-management/documents/${id}/retry`).then(unwrap),
  removeDocument: (id) => apiClient.delete(`/evidence-management/documents/${id}`),
  bulkRemoveDocuments: (document_ids) =>
    apiClient.post('/evidence-management/documents/bulk-remove', { document_ids }).then(unwrap),

  updateMapping: (id, body) =>
    apiClient.patch(`/evidence-management/mappings/${id}`, body).then(unwrap),
  manualAssign: (body) =>
    apiClient.post('/evidence-management/mappings/manual-assign', body).then(unwrap),
  confirmMapping: (id, body = {}) =>
    apiClient.post(`/evidence-management/mappings/${id}/confirm`, body).then(unwrap),
  bulkConfirm: (mapping_ids) =>
    apiClient.post('/evidence-management/mappings/bulk-confirm', { mapping_ids }).then(unwrap),
  rejectMapping: (id, reason = '') =>
    apiClient.post(`/evidence-management/mappings/${id}/reject`, { reason }).then(unwrap),

  // Reusable Mapping Template Library
  listTemplates: (params) =>
    apiClient.get('/evidence-management/mapping-templates', { params }).then(unwrapList),
  getTemplate: (id) =>
    apiClient.get(`/evidence-management/mapping-templates/${id}`).then(unwrap),
  createTemplate: (body) =>
    apiClient.post('/evidence-management/mapping-templates', body).then(unwrap),
  updateTemplate: (id, body) =>
    apiClient.patch(`/evidence-management/mapping-templates/${id}`, body).then(unwrap),
  duplicateTemplate: (id) =>
    apiClient.post(`/evidence-management/mapping-templates/${id}/duplicate`).then(unwrap),
  archiveTemplate: (id) =>
    apiClient.post(`/evidence-management/mapping-templates/${id}/archive`).then(unwrap),
  restoreTemplate: (id) =>
    apiClient.post(`/evidence-management/mapping-templates/${id}/restore`).then(unwrap),
  approveTemplate: (id) =>
    apiClient.post(`/evidence-management/mapping-templates/${id}/approve`).then(unwrap),
  listTemplateUsage: (id, params) =>
    apiClient.get(`/evidence-management/mapping-templates/${id}/usage`, { params }).then(unwrapList),
  saveFromMapping: (body) =>
    apiClient.post('/evidence-management/mapping-templates/save-from-mapping', body).then(unwrap),
  importTemplateFile: (file, meta = {}) => {
    const form = new FormData();
    form.append('template', file);
    Object.entries(meta).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') form.append(k, String(v));
    });
    return apiClient
      .post('/evidence-management/mapping-templates/import', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      .then(unwrap);
  },
  recommendTemplates: (body) =>
    apiClient.post('/evidence-management/mapping-templates/recommend', body).then(unwrap),
  applyTemplateToBatch: (templateId, body) =>
    apiClient.post(`/evidence-management/mapping-templates/${templateId}/apply`, body).then(unwrap),
};

export const superAdminApi = {
  getDashboard: () => apiClient.get('/super-admin/dashboard').then(unwrap),
  listOrganisations: (params) => apiClient.get('/super-admin/organisations', { params }).then(unwrapList),
  createOrganisation: (body) => apiClient.post('/super-admin/organisations', body).then(unwrap),
  getOrganisation: (id) => apiClient.get(`/super-admin/organisations/${id}`).then(unwrap),
  updateOrganisation: (id, body) => apiClient.patch(`/super-admin/organisations/${id}`, body).then(unwrap),
  updateOrgStatus: (id, body) => apiClient.patch(`/super-admin/organisations/${id}/status`, body).then(unwrap),
  deleteOrganisation: (id) => apiClient.delete(`/super-admin/organisations/${id}`).then(unwrap),
  assignAdmin: (orgId, body) => apiClient.post(`/super-admin/organisations/${orgId}/admins`, body).then(unwrap),
  listAuditLogs: (params) => apiClient.get('/super-admin/audit-logs', { params }).then(unwrapList),

  listStandards: (params) => apiClient.get('/super-admin/standards', { params }).then(unwrap),
  createStandard: (body) => apiClient.post('/super-admin/standards', body).then(unwrap),
  updateStandard: (id, body) => apiClient.patch(`/super-admin/standards/${id}`, body).then(unwrap),

  listEmissionFactors: (params) => apiClient.get('/super-admin/emission-factors', { params }).then(unwrapList),
  createEmissionFactor: (body) => apiClient.post('/super-admin/emission-factors', body).then(unwrap),
  updateEmissionFactor: (id, body) => apiClient.patch(`/super-admin/emission-factors/${id}`, body).then(unwrap),

  listKpiTemplates: () => apiClient.get('/super-admin/kpi-templates').then(unwrap),
  createKpiTemplate: (body) => apiClient.post('/super-admin/kpi-templates', body).then(unwrap),
};

