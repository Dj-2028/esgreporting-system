'use strict';

const multer = require('multer');
const env = require('../config/env');

/** Single evidence file in memory (hashed before storing) — backend.md §8.5. */
const uploadSingleEvidence = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_FILE_MB * 1024 * 1024, files: 1 },
}).single('file');

/** Bulk evidence files in memory (hashed & deduplicated before storing). */
const uploadBulkEvidence = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_FILE_MB * 1024 * 1024, files: env.BULK_MAX_FILES },
}).array('files', env.BULK_MAX_FILES);

/** Mapping template file (CSV or XLSX). */
const uploadMappingTemplate = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
}).single('template');

module.exports = { uploadSingleEvidence, uploadBulkEvidence, uploadMappingTemplate };

