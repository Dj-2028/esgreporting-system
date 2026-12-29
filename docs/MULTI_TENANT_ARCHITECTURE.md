# Multi-Organisation ESG Architecture & ERD

## Hierarchy
```text
Platform (Super Admin)
  └── Organisation (status: Active | Suspended | Archived)
        └── Business Unit
              └── Facility / Location
                    └── Department
                          └── KPI / KPI Record (Reporting Period)
                                └── Evidence (Individual / Bulk Repository)
```

## Core Multi-Tenant ERD
```mermaid
erDiagram
    ORGANIZATION ||--o{ ORGANISATION_MEMBERSHIP : has
    APP_USER ||--o{ ORGANISATION_MEMBERSHIP : holds
    ORGANIZATION ||--o{ BUSINESS_UNIT : owns
    BUSINESS_UNIT ||--o{ FACILITY : contains
    ORGANIZATION ||--o{ FACILITY : owns
    ORGANIZATION ||--o{ DEPARTMENT : owns
    ORGANIZATION ||--o{ KPI : defines
    ORGANIZATION ||--o{ REPORTING_PERIOD : opens
    ORGANIZATION ||--o{ KPI_RECORD : tracks
    ORGANIZATION ||--o{ EVIDENCE_BATCH : uploads
    ORGANIZATION ||--o{ EVIDENCE_DOCUMENT : archives
    ORGANIZATION ||--o{ EVIDENCE_MAPPING : links
    ORGANIZATION ||--o{ AUDIT_LOG : records
    ESG_STANDARD }o--o{ ORGANIZATION : selected_standards
    EMISSION_FACTOR ||--o{ KPI_RECORD : reference_only
```

## Key Security Guarantees
1. **Server-Derived Tenant Context:** Every protected request derives `req.user.organization_id` from the signed JWT (`payload.org`), validated against active `OrganisationMembership` and active `Organization` status (`Active`).
2. **Suspended / Archived Blocking:** Tenant users belonging to `Suspended` or `Archived` organisations receive `403 ORGANISATION_SUSPENDED` immediately.
3. **Read-Only Super Admin Inspection:** When a Super Admin switches into a tenant organisation via `POST /api/auth/switch-organisation`, the issued token sets `ro: true` by default, blocking `POST`/`PATCH`/`PUT`/`DELETE` mutations on tenant endpoints (`403 READ_ONLY_CONTEXT`) and recording `SUPER_ADMIN_ACCESS` in `audit_log`.
4. **Cross-Tenant ID Enumeration Prevention:** Any attempt to read or modify a record belonging to another organisation returns `404 Not Found`.

## New APIs
- `GET /api/super-admin/dashboard`
- `GET/POST /api/super-admin/organisations`
- `GET/PATCH /api/super-admin/organisations/:id`
- `PATCH /api/super-admin/organisations/:id/status`
- `POST /api/super-admin/organisations/:id/admins`
- `GET /api/super-admin/audit-logs`
- `GET/POST/PATCH /api/super-admin/standards`
- `GET/POST/PATCH /api/super-admin/emission-factors`
- `GET/POST /api/super-admin/kpi-templates`
- `GET /api/auth/organisations`
- `POST /api/auth/switch-organisation`

*(All routes are mounted under both `/api/v1/*` and `/api/*`.)*

## Migration & Initial Super Admin Setup
```powershell
# 1. Dry run migration (no writes)
node backend/scripts/migrate-multitenant.js --dry-run

# 2. Apply idempotent migration (creates JSON backup in backend/backups/)
node backend/scripts/migrate-multitenant.js

# 3. Create initial Super Admin from environment variables
$env:SUPER_ADMIN_EMAIL="superadmin@yourdomain.com"
$env:SUPER_ADMIN_PASSWORD="StrongPassword123"
node backend/scripts/create-super-admin.js
```
