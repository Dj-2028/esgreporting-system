'use strict';

/** OpenAPI 3 document served at /api/docs. Paths are added per module. */
module.exports = {
  openapi: '3.0.3',
  info: {
    title: 'ESG Management System API',
    version: '1.0.0',
    description: 'Collect → Verify → Approve → Measure → Report. See backend.md.',
  },
  servers: [{ url: '/api/v1' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      Error: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'VALIDATION_ERROR' },
              message: { type: 'string' },
              request_id: { type: 'string' },
              details: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { field: { type: 'string' }, message: { type: 'string' } },
                },
              },
            },
          },
        },
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/health': {
      get: {
        summary: 'Health check',
        security: [],
        responses: {
          200: {
            description: 'API and database are up',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status: { type: 'string', example: 'ok' },
                    db: { type: 'string', example: 'up' },
                  },
                },
              },
            },
          },
          503: { description: 'Database unavailable' },
        },
      },
    },
    '/notifications': {
      get: {
        summary: 'List current user notifications',
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer' } },
          { name: 'limit', in: 'query', schema: { type: 'integer' } },
          { name: 'is_read', in: 'query', schema: { type: 'string', enum: ['true', 'false'] } },
          { name: 'type', in: 'query', schema: { type: 'string' } },
        ],
        responses: { 200: { description: 'Paginated notifications with meta.unread_count' } },
      },
    },
    '/notifications/unread-count': {
      get: {
        summary: 'Get unread notification count for current user',
        responses: { 200: { description: 'Unread notification count' } },
      },
    },
    '/notifications/read-all': {
      post: {
        summary: 'Mark all unread notifications as read',
        responses: { 200: { description: 'Count of notifications marked read' } },
      },
    },
    '/notifications/{id}/read': {
      patch: {
        summary: 'Mark a notification as read',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Updated notification' }, 404: { description: 'Not found' } },
      },
    },
    '/notifications/{id}': {
      delete: {
        summary: 'Delete a notification',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 204: { description: 'Deleted' }, 404: { description: 'Not found' } },
      },
    },
    '/evidence-management/analytics': {
      get: { summary: 'Get Evidence Management KPI analytics and coverage by pillar', responses: { 200: { description: 'Analytics summary' } } },
    },
    '/evidence-management/batches': {
      get: { summary: 'List bulk upload batches', responses: { 200: { description: 'Paginated batches' } } },
      post: { summary: 'Create a bulk upload batch', responses: { 201: { description: 'Created batch' } } },
    },
    '/evidence-management/batches/{id}': {
      get: { summary: 'Get batch progress & job summary', responses: { 200: { description: 'Batch details' } } },
    },
    '/evidence-management/batches/{id}/files': {
      post: { summary: 'Upload multiple evidence files into a batch', responses: { 201: { description: 'Upload results & batch state' } } },
    },
    '/evidence-management/batches/{id}/template': {
      post: { summary: 'Upload CSV/XLSX mapping template for a batch', responses: { 200: { description: 'Row-level validation results' } } },
    },
    '/evidence-management/templates/mapping': {
      get: { summary: 'Download CSV/XLSX mapping template', responses: { 200: { description: 'Template file' } } },
    },
    '/evidence-management/mappings': {
      get: { summary: 'List documents & KPI mapping suggestions', responses: { 200: { description: 'Paginated mapping review rows' } } },
    },
    '/evidence-management/mappings/{id}/confirm': {
      post: { summary: 'Confirm a mapping and attach evidence to KPI record', responses: { 200: { description: 'Confirmed mapping & evidence ID' } } },
    },
    '/evidence-management/mappings/bulk-confirm': {
      post: { summary: 'Bulk confirm multiple mappings', responses: { 200: { description: 'Confirmed & failed arrays' } } },
    },
    '/evidence-management/mappings/{id}/reject': {
      post: { summary: 'Reject a suggested mapping', responses: { 200: { description: 'Rejected mapping' } } },
    },
    '/evidence-management/repository': {
      get: { summary: 'Centralised Evidence Repository', responses: { 200: { description: 'Paginated repository documents' } } },
    },
  },
};

