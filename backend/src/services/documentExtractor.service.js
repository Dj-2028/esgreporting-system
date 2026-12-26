'use strict';

const zlib = require('zlib');
const { Readable } = require('stream');
const ExcelJS = require('exceljs');
const csv = require('fast-csv');
const env = require('../config/env');
const logger = require('../utils/logger');

const MAX_EXTRACTED_CHARS = 24000;

/** Strip control chars (except \n, \r, \t) and collapse excessive whitespace. */
function sanitizeText(raw) {
  if (!raw) return '';
  return String(raw)
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_EXTRACTED_CHARS);
}

/** Decode PDF literal string escapes. */
function decodePdfString(str) {
  return str
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\');
}

/** Extract readable text from uncompressed PDF content stream chunk. */
function extractPdfOperators(content) {
  const parts = [];
  // Match (text) Tj
  const tjRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g;
  let m;
  while ((m = tjRe.exec(content)) !== null) {
    parts.push(decodePdfString(m[1]));
  }
  // Match [(text) -10 (text)] TJ
  const tjArrRe = /\[(.*?)\]\s*TJ/gs;
  while ((m = tjArrRe.exec(content)) !== null) {
    const inner = m[1];
    const litRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
    let lm;
    const chunk = [];
    while ((lm = litRe.exec(inner)) !== null) {
      chunk.push(decodePdfString(lm[1]));
    }
    if (chunk.length) parts.push(chunk.join(''));
  }
  return parts.join(' ');
}

/** Pure-JS PDF text extraction supporting FlateDecode streams & raw PDF text. */
function extractPdfText(buffer) {
  const textChunks = [];
  const streamStartMarker = Buffer.from('stream');
  const streamEndMarker = Buffer.from('endstream');

  let pos = 0;
  let inspected = 0;
  while (pos < buffer.length && inspected < 200) {
    const sIdx = buffer.indexOf(streamStartMarker, pos);
    if (sIdx === -1) break;
    const afterStart = sIdx + streamStartMarker.length;
    let dataStart = afterStart;
    if (buffer[dataStart] === 0x0d && buffer[dataStart + 1] === 0x0a) dataStart += 2;
    else if (buffer[dataStart] === 0x0a || buffer[dataStart] === 0x0d) dataStart += 1;
    else {
      pos = afterStart;
      continue;
    }

    const eIdx = buffer.indexOf(streamEndMarker, dataStart);
    if (eIdx === -1) break;
    let dataEnd = eIdx;
    while (dataEnd > dataStart && (buffer[dataEnd - 1] === 0x0a || buffer[dataEnd - 1] === 0x0d)) {
      dataEnd -= 1;
    }

    const rawSlice = buffer.subarray(dataStart, dataEnd);
    inspected += 1;

    // Try inflating FlateDecode streams; otherwise inspect raw bytes
    let decodedStr = null;
    try {
      const inflated = zlib.inflateSync(rawSlice);
      decodedStr = inflated.toString('latin1');
    } catch {
      decodedStr = rawSlice.toString('latin1');
    }

    const opText = extractPdfOperators(decodedStr);
    if (opText.trim()) textChunks.push(opText);

    pos = eIdx + streamEndMarker.length;
    if (textChunks.join('\n').length >= MAX_EXTRACTED_CHARS) break;
  }

  // Fallback: inspect PDF comment/plain text lines (useful for simple text PDFs)
  if (!textChunks.length) {
    const latin = buffer.toString('latin1');
    const plainLines = latin
      .split(/\r?\n/)
      .filter((line) => line.startsWith('% ') && line.length > 3)
      .map((line) => line.slice(2).trim());
    if (plainLines.length) textChunks.push(plainLines.join('\n'));
    else {
      const opDirect = extractPdfOperators(latin);
      if (opDirect.trim()) textChunks.push(opDirect);
    }
  }

  return sanitizeText(textChunks.join('\n'));
}

/** Pure-JS DOCX extractor: locates word/document.xml inside ZIP local headers. */
function extractDocxText(buffer) {
  const sig = 0x04034b50; // ZIP local file header
  let offset = 0;

  while (offset + 30 < buffer.length) {
    if (buffer.readUInt32LE(offset) !== sig) {
      offset += 1;
      continue;
    }
    const compression = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    if (dataStart > buffer.length) break;
    const fileName = buffer.subarray(nameStart, nameStart + nameLen).toString('utf8');
    const dataEnd = compressedSize > 0 ? dataStart + compressedSize : buffer.length;

    if (fileName === 'word/document.xml' && dataEnd <= buffer.length) {
      const entry = buffer.subarray(dataStart, dataEnd);
      let xml = '';
      if (compression === 0) xml = entry.toString('utf8');
      else if (compression === 8) xml = zlib.inflateRawSync(entry).toString('utf8');
      else break;

      const text = xml
        .replace(/<\/w:p>/g, '\n')
        .replace(/<\/w:tr>/g, '\n')
        .replace(/<\/w:tc>/g, ' | ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'");
      return sanitizeText(text);
    }

    offset = compressedSize > 0 ? dataEnd : nameStart + nameLen;
  }
  return '';
}

async function extractCsvText(buffer) {
  return new Promise((resolve, reject) => {
    const rows = [];
    let count = 0;
    Readable.from(buffer)
      .pipe(csv.parse({ headers: false, ignoreEmpty: true, trim: true }))
      .on('error', reject)
      .on('data', (row) => {
        if (count < 250) {
          rows.push(row.join(' | '));
          count += 1;
        }
      })
      .on('end', () => resolve(sanitizeText(rows.join('\n'))));
  });
}

async function extractXlsxText(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const lines = [];
  wb.eachSheet((ws) => {
    lines.push(`[Sheet: ${ws.name}]`);
    let rowCount = 0;
    ws.eachRow((row) => {
      if (rowCount >= 250) return;
      const vals = row.values
        .slice(1)
        .map((v) => {
          if (v == null) return '';
          if (typeof v === 'object' && v.result !== undefined) return String(v.result);
          if (typeof v === 'object' && v.text !== undefined) return String(v.text);
          if (v instanceof Date) return v.toISOString().slice(0, 10);
          return String(v);
        })
        .filter((s) => s.trim().length > 0);
      if (vals.length) {
        lines.push(vals.join(' | '));
        rowCount += 1;
      }
    });
  });
  return sanitizeText(lines.join('\n'));
}

/** Optional external OCR adapter (no data transmitted unless explicitly enabled). */
async function runOptionalOcr(buffer, mimeType, fileName) {
  if (!env.OCR_ENABLED || !env.OCR_ENDPOINT) {
    return { text: '', ocr_status: 'unavailable' };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const headers = { 'Content-Type': 'application/json' };
    if (env.OCR_API_KEY) headers.Authorization = `Bearer ${env.OCR_API_KEY}`;

    const res = await fetch(env.OCR_ENDPOINT, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        file_name: fileName,
        mime_type: mimeType,
        content_base64: buffer.toString('base64'),
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      logger.warn({ status: res.status, fileName }, 'OCR endpoint returned non-OK');
      return { text: '', ocr_status: 'failed' };
    }
    const json = await res.json();
    const text = sanitizeText(json?.text || json?.data?.text || '');
    return { text, ocr_status: text ? 'completed' : 'failed' };
  } catch (err) {
    logger.warn({ err, fileName }, 'OCR request failed');
    return { text: '', ocr_status: 'failed' };
  }
}

// ---------------------------------------------------------------------------
// Document Classification Rules (9 categories)
// ---------------------------------------------------------------------------

const CLASSIFICATION_RULES = [
  {
    type: 'Electricity Bill',
    keywords: [
      'electricity',
      'electric',
      'power bill',
      'utility bill',
      'kwh',
      'mwh',
      'kilowatt',
      'grid',
      'meter reading',
      'energy consumption',
      'tariff',
      'bescom',
      'tata power',
      'discom',
    ],
  },
  {
    type: 'Water Bill',
    keywords: [
      'water bill',
      'water consumption',
      'water usage',
      'water supply',
      'sewage',
      'effluent',
      'm3',
      'm³',
      'kilolitre',
      'kiloliter',
      'kl',
      'cubic meter',
      'withdrawal',
    ],
  },
  {
    type: 'Fuel Consumption Record',
    keywords: [
      'fuel',
      'diesel',
      'petrol',
      'gasoline',
      'natural gas',
      'lpg',
      'cng',
      'generator',
      'dg set',
      'boiler',
      'litres',
      'liters',
      'gallon',
      'scope 1',
      'combustion',
    ],
  },
  {
    type: 'Waste Management Report',
    keywords: [
      'waste',
      'landfill',
      'recycling',
      'recycled',
      'hazardous',
      'disposal',
      'compost',
      'incineration',
      'manifest',
      'scrap',
      'e-waste',
      'diverted',
    ],
  },
  {
    type: 'Employee Training Record',
    keywords: [
      'training',
      'workshop',
      'attendance',
      'anti-corruption',
      'code of conduct',
      'course',
      'certification training',
      'learning',
      'hr training',
      'employees trained',
      'ethics',
    ],
  },
  {
    type: 'Health and Safety Report',
    keywords: [
      'safety',
      'ltifr',
      'lost-time',
      'lost time',
      'injury',
      'incident',
      'near miss',
      'ohs',
      'ehs',
      'hse',
      'fatality',
      'hours worked',
      'first aid',
      'osha',
      'fire drill',
    ],
  },
  {
    type: 'Compliance Certificate',
    keywords: [
      'certificate',
      'iso 14001',
      'iso 45001',
      'iso 9001',
      'consent to operate',
      'cto',
      'compliance',
      'noc',
      'permit',
      'license',
      'accreditation',
      'audit certificate',
      'pollution control',
    ],
  },
  {
    type: 'Financial and Procurement Document',
    keywords: [
      'purchase order',
      'procurement',
      'vendor',
      'supplier',
      'ledger',
      'balance sheet',
      'financial',
      'tax',
      'receipt',
      'remittance',
      'expense',
      'payment voucher',
    ],
  },
];

function classifyDocument(fileName, text) {
  const nameLower = String(fileName || '').toLowerCase();
  const bodyLower = String(text || '').toLowerCase();
  const matchedKeywords = new Set();
  let best = { type: 'Other Supporting Evidence', score: 0, keywords: [] };

  for (const rule of CLASSIFICATION_RULES) {
    let score = 0;
    const hits = [];
    for (const kw of rule.keywords) {
      const inName = nameLower.includes(kw);
      const inBody = bodyLower.includes(kw);
      if (inName) {
        score += 3;
        hits.push(kw);
      }
      if (inBody) {
        score += 2;
        if (!hits.includes(kw)) hits.push(kw);
      }
    }
    if (score > best.score) {
      best = { type: rule.type, score, keywords: hits };
    }
    for (const h of hits) matchedKeywords.add(h);
  }

  const confidence =
    best.score === 0 ? 0.15 : Math.min(0.95, Math.round((0.35 + best.score * 0.08) * 100) / 100);

  return {
    document_type: best.type,
    classification_confidence: confidence,
    keywords: [...matchedKeywords].slice(0, 20),
  };
}

// ---------------------------------------------------------------------------
// Structured Field Extraction (never fabricates missing values)
// ---------------------------------------------------------------------------

const UNIT_PATTERNS = [
  { regex: /([\d,]+(?:\.\d+)?)\s*(t\s*co2e|tco2e|mt\s*co2e|tonnes?\s*co2e?)/i, unit: 'tCO2e' },
  { regex: /([\d,]+(?:\.\d+)?)\s*(mwh)\b/i, unit: 'MWh' },
  { regex: /([\d,]+(?:\.\d+)?)\s*(kwh)\b/i, unit: 'kWh' },
  { regex: /([\d,]+(?:\.\d+)?)\s*(m3|m³|cubic\s*meters?|kl|kilolitres?|kiloliters?)\b/i, unit: 'm3' },
  { regex: /([\d,]+(?:\.\d+)?)\s*(tonnes?|metric\s*tons?|mt)\b/i, unit: 'tonnes' },
  { regex: /([\d,]+(?:\.\d+)?)\s*(kg|kilograms?)\b/i, unit: 'kg' },
  { regex: /([\d,]+(?:\.\d+)?)\s*(litres?|liters?|l)\b/i, unit: 'L' },
  { regex: /([\d,]+(?:\.\d+)?)\s*(hours?|hrs?)\b/i, unit: 'hours' },
  { regex: /([\d,]+(?:\.\d+)?)\s*(%)/, unit: '%' },
];

function parseNumericToken(raw) {
  const cleaned = String(raw || '').replace(/,/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function extractStructuredFields(text, fileName, docType) {
  const source = `${fileName || ''}\n${text || ''}`;

  // Dates (YYYY-MM-DD or DD/MM/YYYY or DD-MM-YYYY)
  const dateMatches = [
    ...source.matchAll(/\b(20\d{2}[-/](?:0?[1-9]|1[0-2])[-/](?:0?[1-9]|[12]\d|3[01]))\b/g),
  ].map((m) => m[1]);
  const dmyMatches = [
    ...source.matchAll(/\b((?:0?[1-9]|[12]\d|3[01])[-/](?:0?[1-9]|1[0-2])[-/]20\d{2})\b/g),
  ].map((m) => m[1]);
  const allDates = [...dateMatches, ...dmyMatches];

  const document_date = allDates[0] || null;
  const reporting_date_range =
    allDates.length >= 2 ? `${allDates[0]} to ${allDates[1]}` : null;

  // Explicit range label e.g. "Period: Jan 2026 - Mar 2026" or CSV "Billing Period | 2026-01-01 to 2026-03-31"
  let explicitRange = null;
  const rangeMatch = source.match(
    /(?:reporting\s+period|billing\s+period|period)\s*[:|-]\s*([^\n|]{4,60})/i,
  );
  if (rangeMatch) explicitRange = rangeMatch[1].trim();

  // Reference / invoice number
  let reference_number = null;
  const refMatch = source.match(
    /(?:invoice|bill|ref(?:erence)?|po|certificate|manifest)\s*(?:no\.?|number|#)\s*(?:[:|-]|\s)*([A-Za-z0-9][A-Za-z0-9/_-]{2,40})/i,
  );
  if (refMatch) reference_number = refMatch[1].trim();

  // Department
  let department = null;
  const deptMatch = source.match(/department\s*[:|-]\s*([^\n|,;]{2,60})/i);
  if (deptMatch) department = deptMatch[1].trim();

  // Organisation / facility
  let organization_or_facility = null;
  const orgMatch = source.match(/(?:organisation|organization|facility|plant|site|company)\s*[:|-]\s*([^\n|]{2,80})/i);
  if (orgMatch) organization_or_facility = orgMatch[1].trim();

  // Measurement value + unit
  let measurement_value = null;
  let unit = null;
  for (const p of UNIT_PATTERNS) {
    const m = source.match(p.regex);
    if (m) {
      const val = parseNumericToken(m[1]);
      if (val !== null) {
        measurement_value = val;
        unit = p.unit;
        break;
      }
    }
  }

  // Supporting text snippet
  const supporting_text = text ? text.slice(0, 1200) : null;

  const extracted = {
    document_type: docType,
    document_date,
    reporting_date_range: explicitRange || reporting_date_range,
    department,
    organization_or_facility,
    reference_number,
    measurement_value,
    unit,
    supporting_text,
    raw_text_preview: text ? text.slice(0, 4000) : null,
  };

  const unavailable_fields = [];
  for (const field of [
    'document_date',
    'reporting_date_range',
    'department',
    'organization_or_facility',
    'reference_number',
    'measurement_value',
    'unit',
    'supporting_text',
  ]) {
    if (extracted[field] === null || extracted[field] === '') {
      unavailable_fields.push(field);
    }
  }

  return { ...extracted, unavailable_fields };
}

/**
 * Main entry point: extracts text, classifies document, and pulls structured metadata.
 * Treats all document contents strictly as untrusted data.
 */
async function extractAndClassify({ buffer, mimeType, fileName }) {
  let text = '';
  let extraction_method = 'metadata_only';
  let ocr_status = 'not_needed';

  if (mimeType === 'text/csv') {
    text = await extractCsvText(buffer);
    extraction_method = 'csv_parser';
  } else if (
    mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    text = await extractXlsxText(buffer);
    extraction_method = 'xlsx_parser';
  } else if (mimeType === 'application/pdf') {
    text = extractPdfText(buffer);
    extraction_method = 'pdf_text';
    if (text.trim().length < 20) {
      const ocr = await runOptionalOcr(buffer, mimeType, fileName);
      ocr_status = ocr.ocr_status;
      if (ocr.text) {
        text = ocr.text;
        extraction_method = 'pdf_ocr';
      }
    }
  } else if (
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    text = extractDocxText(buffer);
    extraction_method = 'docx_parser';
  } else if (mimeType && mimeType.startsWith('image/')) {
    const ocr = await runOptionalOcr(buffer, mimeType, fileName);
    ocr_status = ocr.ocr_status;
    if (ocr.text) {
      text = ocr.text;
      extraction_method = 'image_ocr';
    } else {
      extraction_method = 'metadata_only';
    }
  }

  const classification = classifyDocument(fileName, text);
  const fields = extractStructuredFields(text, fileName, classification.document_type);
  const extraction_status =
    !text && ocr_status === 'unavailable'
      ? 'Partial'
      : fields.unavailable_fields.length >= 6 && !text
        ? 'Partial'
        : 'Completed';

  return {
    document_type: classification.document_type,
    classification_confidence: classification.classification_confidence,
    extraction_status,
    extracted_data: {
      ...fields,
      keywords: classification.keywords,
      extraction_method,
      ocr_status,
    },
  };
}

module.exports = {
  extractAndClassify,
  classifyDocument,
  extractStructuredFields,
  sanitizeText,
};
