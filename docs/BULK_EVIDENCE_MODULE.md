# Bulk Evidence Upload & Intelligent KPI Mapping Module

## Overview
Adds a centralised **Evidence Management** module to the ESG Reporting System supporting:
- **Bulk Upload** (multi-file drag & drop: PDF, PNG, JPG, XLSX, CSV, DOCX with SHA-256 deduplication and async background processing)
- **Document Classification & Extraction** (CSV, XLSX, PDF text streams, DOCX XML, optional HTTP OCR adapter; never fabricates missing fields)
- **Intelligent KPI Mapping Engine** (Exact KPI Code → Rule-Based Multi-Factor Scoring → Optional AI Semantic Boost with configurable thresholds and manual/rule-based fallback)
- **Three Mapping Methods:** Manual, Template-Based (XLSX/CSV download + row-level validated upload), and AI/Rule-Assisted
- **Centralised Evidence Repository** (single physical file reused across multiple linked KPI records)
- **Full Approval Workflow Separation** (confirming a mapping attaches evidence and surfaces `extracted_value` as a suggestion; it never overwrites `actual_value` or auto-approves ESG records)

## New Database Collections & Schema Changes
1. `evidence_batches` — batch metadata, unique `batch_code`, processing counts, and status.
2. `evidence_documents` — uploaded file metadata, SHA-256 hash, duplicate link, classification, structured `extracted_data`, and `mapping_status`.
3. `evidence_mappings` — document-to-KPI-record links, mapping method, confidence score, explanation, status, extracted value/unit, confirmation & rejection audit fields. Unique partial index on `{ document_id, kpi_record_id }` where `is_active: true`.
4. `evidence_processing_jobs` — background processing job queue & retry tracking.
5. `evidence` *(extended, 100% backward compatible)* — added optional `evidence_document_id`, `evidence_mapping_id`, and `source` (`'individual' | 'bulk'`).

### Migration Notes
Existing historical rows in `evidence` require **no destructive migration**. New fields default to `null` / `'individual'`. In production (`autoIndex: false`), ensure Mongoose creates the new collection indexes during deployment.

## API Endpoints (`/api/v1/evidence-management`)
| Method | Endpoint | Roles | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/analytics` | All authenticated | Total, mapped, pending review, unmapped, failed, confirmed, and ESG pillar coverage |
| `GET` | `/batches` | Admin, Data Owner, Approver | Paginated upload batch history |
| `POST` | `/batches` | Admin, Data Owner | Create a new upload batch |
| `GET` | `/batches/:id` | Admin, Data Owner, Approver | Batch details & live job summary |
| `POST` | `/batches/:id/files` | Admin, Data Owner | Upload multiple files (`files` field); supports `?sync=1` |
| `POST` | `/batches/:id/retry-failed` | Admin, Data Owner | Retry failed documents in a batch |
| `GET` | `/templates/mapping?format=xlsx\|csv` | Admin, Data Owner | Download mapping template |
| `POST` | `/batches/:id/template` | Admin, Data Owner | Upload & validate CSV/XLSX mapping template (`template` field) |
| `GET` | `/mappings` | All authenticated | Searchable, filterable Mapping Review table |
| `POST` | `/mappings/manual-assign` | Admin, Data Owner | Assign multiple documents to a KPI record |
| `PATCH` | `/mappings/:id` | Admin, Data Owner | Edit KPI record, period, extracted value, unit, or remarks |
| `POST` | `/mappings/:id/confirm` | Admin, Data Owner | Confirm mapping & attach evidence (idempotent) |
| `POST` | `/mappings/bulk-confirm` | Admin, Data Owner | Bulk confirm multiple mappings |
| `POST` | `/mappings/:id/reject` | Admin, Data Owner | Reject a suggested mapping |
| `GET` | `/documents/:id` | Scoped | Full document details, extraction results & suggestions |
| `GET` | `/documents/:id/download?inline=1` | Scoped | Secure inline preview or attachment download |
| `POST` | `/documents/:id/retry` | Admin, Uploader | Retry failed document processing |
| `DELETE` | `/documents/:id` | Admin, Uploader | Soft remove unconfirmed document |
| `POST` | `/documents/bulk-remove` | Admin, Uploader | Bulk soft remove unconfirmed documents |
| `GET` | `/repository` | All authenticated | Centralised Evidence Repository (Viewers see approved evidence only) |

## Optional Environment Variables
All new variables have safe defaults so existing deployments keep working unchanged:
```env
BULK_MAX_FILES=50
MAPPING_AUTO_SUGGEST_THRESHOLD=0.75
MAPPING_REVIEW_THRESHOLD=0.45
OCR_ENABLED=false
OCR_ENDPOINT=
OCR_API_KEY=
AI_MAPPING_ENABLED=false
AI_MAPPING_PROVIDER=none   # none | openai | gemini
AI_MAPPING_API_KEY=
AI_MAPPING_MODEL=
```

## Sample Files
- `samples/evidence/sample_electricity_bill.csv`
- `samples/evidence/sample_water_bill.csv`
- `samples/evidence/sample_mapping_template.csv`

## Testing
```powershell
npm --prefix backend test -- tests/bulkEvidence.test.js
npm --prefix frontend test -- tests/unit/evidence.test.jsx
npm --prefix frontend run build
```
