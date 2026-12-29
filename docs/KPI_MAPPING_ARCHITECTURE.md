# KPI Mapping & Document Extraction Architecture

## 1. Are Any API Keys Being Used Right Now?

**No.** By default, the entire extraction, classification, and KPI mapping pipeline runs **100% locally inside your Node.js backend** with **no external API keys**, no paid services, and no documents leaving your server.

In [`backend/src/config/env.js`](../backend/src/config/env.js):
- `AI_MAPPING_ENABLED=false` (default)
- `AI_MAPPING_PROVIDER=none` (default)
- `OCR_ENABLED=false` (default)

External **AI** (`openai` / `gemini`) and **OCR** (HTTP OCR endpoint) are **strictly optional enhancements**. If disabled or if an external call fails, the system automatically falls back to the built-in local rule-based engine.

---

## 2. End-to-End Pipeline (What Actually Happens)

```text
User uploads files (Bulk Upload)
  │
  ▼
1. Validation & Deduplication  [bulkEvidence.service.js]
   • multer (memory buffer, size & count limits)
   • file-type (magic-byte MIME check — never trusts extension/header alone)
   • Node crypto SHA-256 hash check against org's evidence_documents
     └─ Exact duplicate? Reuse existing storage_key & mark Duplicate
     └─ New file? Save once via storage driver (local disk or S3)
  │
  ▼
2. Async Background Job        [evidence_processing_jobs]
   • Queued via setImmediate() (non-blocking HTTP response)
   • Up to 3 retry attempts tracked in MongoDB
  │
  ▼
3. Text Extraction             [documentExtractor.service.js]
   • CSV   → fast-csv parser (up to 250 rows)
   • XLSX  → exceljs workbook parser (sheets & cell values)
   • PDF   → Pure-JS FlateDecode (zlib.inflateSync) + Tj/TJ text operator parser
   • DOCX  → Pure-JS ZIP header reader + zlib.inflateRawSync on word/document.xml
   • PNG/JPG / scanned PDF → Optional HTTP OCR if OCR_ENABLED=true;
             otherwise marked ocr_status="unavailable" (never fabricates text)
  │
  ▼
4. Document Classification     [documentExtractor.service.js]
   • Weighted keyword scoring across filename (+3) and body text (+2)
   • Assigns 1 of 9 categories (Electricity Bill, Water Bill, Fuel Consumption
     Record, Waste Management Report, Employee Training Record, Health and
     Safety Report, Compliance Certificate, Financial and Procurement Document,
     Other Supporting Evidence) + classification confidence score
  │
  ▼
5. Structured Field Extraction [documentExtractor.service.js]
   • Regex extraction for: document_date, reporting_date_range, department,
     organization_or_facility, reference_number, measurement_value, unit,
     keywords, supporting_text snippet
   • Missing fields stay null and are listed in unavailable_fields[]
   • Control chars stripped; content treated strictly as untrusted data
  │
  ▼
6. Intelligent KPI Mapping     [kpiMapping.service.js]
   • Layer 1 — Exact KPI Code Match (+0.65, method: "exact_code")
   • Layer 2 — Multi-Factor Rule-Based Scoring (method: "rule_based"):
       • Document type → ESG Pillar affinity (+0.12)
       • Document type → KPI terminology overlap (up to +0.28)
       • KPI name keyword overlap (up to +0.30)
       • Calculation methodology overlap (up to +0.12)
       • Unit compatibility (kWh/MWh, m³/L/KL, tCO2e, kg/tonnes, %, hours) (+0.18)
       • Department alignment (+0.08)
       • Open KPI record in selected reporting period (+0.05)
       • Assigned Data Owner match (+0.08)
   • Layer 3 — Optional AI Semantic Boost (only if AI_MAPPING_ENABLED=true):
       • Sends ONLY sanitized summary metadata (never raw binary files)
       • Prompt asks for strict JSON [{ kpi_code, score, reason }]
       • Blends score: 0.6 × rule_score + 0.4 × ai_score
       • Any error/timeout falls back silently to rule-based results
  │
  ▼
7. Status Assignment (Configurable Thresholds)
   • score >= 0.75 (MAPPING_AUTO_SUGGEST_THRESHOLD) & clear winner → "Suggested"
   • score >= 0.45 (MAPPING_REVIEW_THRESHOLD) or ambiguous gap < 0.1 → "Review Required"
   • score < 0.45 → "Unmapped"
   • Top 5 candidate suggestions saved to evidence_mappings
  │
  ▼
8. Human Review & Confirmation [MappingReviewPage.jsx]
   • Data Owner / Admin can Confirm, Edit, Reject, Bulk Confirm, or Apply Template
   • Confirming attaches the shared storage_key to the `evidence` collection
     (zero file duplication) and surfaces extracted_value on the KPI Record page
   • NEVER overwrites kpi_record.actual_value or auto-approves ESG records
   • Full audit trail logged in `audit_log`
```

---

## 3. Technology Stack Used

| Layer | Technology / Library | Purpose |
| :--- | :--- | :--- |
| Upload Handling | `multer` | In-memory multipart uploads for bulk files & templates |
| File Type Verification | `file-type` | Magic-byte MIME verification against allowed types |
| Deduplication | Node.js `crypto` (SHA-256) | Prevents duplicate physical storage and duplicate mappings |
| CSV Parsing / Export | `fast-csv` | Parses uploaded CSV evidence & mapping templates |
| Excel Parsing / Export | `exceljs` | Reads XLSX evidence & generates/reads mapping templates |
| PDF Extraction | Pure-JS + Node `zlib` | Decompresses `FlateDecode` streams and extracts `Tj`/`TJ` text |
| DOCX Extraction | Pure-JS + Node `zlib` | Reads `word/document.xml` from DOCX ZIP entries |
| OCR (Optional) | Built-in `fetch` → external HTTP OCR | Disabled by default; enabled via `OCR_ENABLED=true` |
| AI Mapping (Optional) | Built-in `fetch` → OpenAI / Gemini API | Disabled by default; enabled via `AI_MAPPING_ENABLED=true` |
| Persistence | MongoDB + `mongoose` | Stores batches, docs, mappings, jobs, audit logs |
| File Storage | Local disk / AWS S3 (`storage/`) | Reuses the existing app storage driver |

---

## 4. How to Optionally Enable AI or OCR Later

Add these variables to `backend/.env` (or Render Environment Variables):

### Option A — Enable Google Gemini AI Mapping
```env
AI_MAPPING_ENABLED=true
AI_MAPPING_PROVIDER=gemini
AI_MAPPING_API_KEY=<your-gemini-api-key>
AI_MAPPING_MODEL=gemini-2.0-flash
```

### Option B — Enable OpenAI Mapping
```env
AI_MAPPING_ENABLED=true
AI_MAPPING_PROVIDER=openai
AI_MAPPING_API_KEY=<your-openai-api-key>
AI_MAPPING_MODEL=gpt-4o-mini
```

### Option C — Enable External OCR (for scanned PDFs & images)
```env
OCR_ENABLED=true
OCR_ENDPOINT=https://your-ocr-service.example.com/extract
OCR_API_KEY=<your-ocr-api-key>
```
