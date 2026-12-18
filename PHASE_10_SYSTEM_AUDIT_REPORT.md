# PHASE 10 — ALPHA LAB PATHOLOGY COMPLETE SYSTEM AUDIT REPORT

**Audit Date:** 2026-12-18  
**Repository Preserved:** Yes (no modules deleted, overwritten, or refactored; only surgical security fixes applied)  
**Overall Deployment Status:** **`NOT READY`** *(requires Cloud SQL provisioning, live external credentials, and staging verification before moving to Controlled Pilot or Production)*

---

## Executive Summary Metrics

1. **Total Modules (UI Portal Modules in `src/modules/`):** 15 module directories (`admin`, `auth`, `billing`, `cms`, `finance`, `governance`, `lims`, `lis`, `master`, `ops`, `portals`, `public`, `qms`, `specialty`, `specimens`, `trf` → **16 directories total**), backed by **9 Express route modules** (`foundation`, `masterData`, `patientTrf`, `specimens`, `lis`, `financeComms`, `phase07`, `phase08`, `phase09`), **80 PostgreSQL tables**, and **8 SQL migrations (`0001`–`0008`)**.
2. **Fully Functional Modules (Code + Automated Logic Verified):** Public Website & CMS logic, Unified Auth UI (Firebase Auth client), RBAC/PBAC Permission Engine (17 roles), Master Data Console, Specimen Barcode/Code 128B & Cold-Chain Logic, Advanced LIS & 9-Department Templates, WSI Viewer, Specialty Reporting Workstation, Binary Clinical PDF 1.4 Generator, Invoice PDF Generator, Error/Security Monitoring Ring Buffers, Thermal Printer ZPL/EPL/TSPL Generator, HL7 v2.x & ASTM E1381/E1394 Parsers, Bilingual i18n Dictionary (85/85 EN↔HI keys).
3. **Partially Functional Modules (Require Live Cloud SQL or External Credentials):** Patient Registration & Digital TRF, Specimen Custody & Dispatch Manifests, Finance/Accounts & Ledger Reconciliation, Franchise Lifecycle & QMS/Compliance Consoles, Website CMS Live Persistence, Payment Gateway Checkout, SMS/WhatsApp/Email Dispatchers, Google Maps Centre Locator, Production Readiness Dashboard (shows honest `HOLD` states until infra is wired).
4. **Non-Functional Modules (In Current Unprovisioned Environment):** None broken in code; **PostgreSQL-backed CRUD endpoints return HTTP `500` intentionally** until `SQL_HOST` / Cloud SQL is provisioned (previously hung for 15s; now fail fast cleanly).

---

## 5. Critical Bugs & 6. Security Vulnerabilities (Found & Remediated in This Audit)

| # | Severity | Category | File(s) | Finding | Status |
|---|---|---|---|---|---|
| 1 | **Critical** | Authorization / Cross-Patient Privacy | `server/routes/patientTrf.ts` (8 GET routes) | Authenticated `PATIENT` accounts could reach staff read routes (`/patients`, `/patients/duplicates`, `/patients/:id/history`, `/patients/documents/:id/download`, `/trf/orders`, `/trf/discounts`, `/trf/invoices`, `/trf/dues`) because only `requireAuth` was applied. | **Fixed** — Added `requireRoles([...PATIENT_TRF_READ_ROLES])` (and finance-scoped roles on discounts/invoices/dues) excluding `PATIENT`. |
| 2 | **Critical** | Authorization / Specimen Exposure | `server/routes/specimens.ts` (5 routes) | `/specimens/bootstrap`, `/specimens/:id/label-printed`, `/specimens/scan-validate`, `/specimens/:id/custody`, `/logistics/manifests` lacked `requireRoles([...LAB_OPS_ROLES])`. | **Fixed** — Applied `requireRoles([...LAB_OPS_ROLES])` to all 5 routes. |
| 3 | **Critical** | RLS Session Scope Leak | `src/middleware/auth.ts:238` | `withRlsTransaction` always injected `user.primaryBranchId` (default `'LAB-DEL-01'`) into `app.allowed_branch_ids`, even for self-registered `PATIENT` users with `assignedBranchIds: []`. | **Fixed** — `PATIENT` role now only receives `user.assignedBranchIds` inside `app.allowed_branch_ids`. |
| 4 | **High** | Unsafe URL Rendering | `src/components/lis/WsiViewer.tsx:652` | External tile manifest `<a href={...}>` relied solely on server-side validation without client-side scheme verification. | **Fixed** — Guarded anchor render with `isSafeExternalTileUrl(...)`. |
| 5 | **High** | Missing DB RLS on 22 Tables | `drizzle/0001..0008.sql` | 58/80 PostgreSQL tables have `ENABLE ROW LEVEL SECURITY`. 22 tables lack RLS — notably `users`, `role_invites`, `qualification_records`, and `favorite_tests` (the other 18 are global/reference catalogue tables). | **Open (Medium/High)** — Documented for staging DB migration carefully because `syncFirebaseUserToPg` queries `users`/`role_invites` prior to `withRlsTransaction`. |
| 6 | **Medium** | Reproducible Builds / Supply Chain | Repo root | No `package-lock.json` present (`bun.lock` was removed during npm migration); `npm audit` cannot run until a lockfile is generated. | **Open** — Run `npm install --package-lock-only && npm audit` before CI/CD deployment. |

---

## 7. Database Issues

- **Critical (`NOT READY`):** `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_ADMIN_USER`, and `SQL_ADMIN_PASSWORD` are **not provisioned** in this runtime environment. Live transaction rollback, constraint enforcement, and RLS policy execution against real PostgreSQL could **not** be executed end-to-end against a live server.
- **High:** 22 of 80 tables (including `users`, `role_invites`, `qualification_records`, `favorite_tests`) do not yet have `ENABLE ROW LEVEL SECURITY`.
- **Verified Strong:** Schema covers 80 relational tables with foreign keys, composite/partial performance indexes (`drizzle/0008_phase09_indexes_and_rls.sql`), append-only trigger on `specimen_chain_of_custody`, and RLS on all clinical, specimen, billing, LIS, QMS, franchise, and CMS tables (58/80).

---

## 8. Integration Audit Matrix (Genuine vs Partial vs Unconfigured)

| Integration | Status | Evidence |
|---|---|---|
| **Firebase Authentication (Client + Admin SDK)** | **PARTIALLY WORKING** | Real `firebase-applet-config.json` & SDK initialized; live staff account provisioning/sync requires Cloud SQL `users` table. |
| **PostgreSQL / Cloud SQL (Drizzle + pg)** | **NOT CONNECTED** | Real schema, migrations `0001..0008`, and pool code present; `SQL_HOST` unset (fails fast cleanly). |
| **Payment Gateway (Razorpay-compatible)** | **NOT CONFIGURED (No Simulation in Prod)** | Real Orders API & HMAC-SHA256 webhook verification implemented; returns `503` in production when keys missing. |
| **WhatsApp Business Cloud API** | **NOT CONFIGURED (No Simulation)** | Real Meta Graph v20+ HTTPS dispatcher with SSRF guard; returns `503` when credentials missing. |
| **SMS Gateway (TRAI DLT)** | **NOT CONFIGURED (No Simulation)** | Real HTTPS dispatcher with DLT entity/sender/template IDs; returns `503` when credentials missing. |
| **Transactional Email** | **NOT CONFIGURED (No Simulation)** | Real HTTPS dispatcher with SSRF guard; returns `503` when credentials missing. |
| **Google Maps Locator** | **PARTIALLY WORKING** | Real `@vis.gl/react-google-maps` component wired; `VITE_GOOGLE_MAPS_API_KEY` not set in env (falls back to directory view). |
| **Thermal Barcode Printers (ZPL/EPL/TSPL)** | **CODE READY / HARDWARE UNTESTED** | Real sanitized raw command generators verified; requires physical printer bridge test (TCP 9100 / QZ Tray). |
| **Laboratory Analyzers (HL7 v2.x / ASTM E1381/E1394)** | **CODE READY / HARDWARE UNTESTED** | Real HL7 parser + `MSA\|AA`/`AE` ACK + ASTM Mod-256 checksum parser tested live via HTTP; requires physical instrument test & `ANALYZER_INGEST_KEY`. |
| **NABL / Legal / DPDP Compliance** | **NOT CERTIFIED** | Application enforces truthful accreditation gating and consent flags, **but legal/NABL compliance is NOT claimed** without physical certificates, legal review, and accredited audit. |

---

## 9. Clinical Workflow Issues

- **High:** Live PostgreSQL workflow persistence for the 15-step synthetic patient journey could not run against a real database (offline here); domain-layer end-to-end tests (`tests/phase10-audit.test.ts`) pass for all 15 steps and all 7 specialty areas (CBC/GBP, Urine/Body Fluids, Cytopathology, Histopathology, IHC, Microbiology, Biochemistry).
- **Medium:** Some internal portal module headings and form labels remain English-only even though `src/lib/i18n.tsx` has 85/85 EN↔HI dictionary key parity.
- **Verified Strong:** AI actors, technicians, reception, and admins are strictly blocked from signing diagnostic reports; non-repeatable specimens block routine recollection; critical medical alerts unconditionally bypass unpaid billing holds; unverified payment screenshots never mark invoices `PAID`.

---

## 10. Performance Issues

- **Medium:** Production Vite client bundle emits a single large JS chunk (`dist/assets/index-B5p_RsvC.js`: **2,014.19 kB** raw / **506.33 kB** gzipped). Adding route/module `React.lazy()` code splitting is recommended after Cloud SQL rollout.
- **Low:** Vite emits a minor deprecation warning about `__dirname` in `vite.config.ts` (switch to `import.meta.dirname` in a future maintenance pass).
- **Verified Strong:** Concurrent HTTP load check against `/api/health` achieved **320.86 req/s**, **0% errors**, `p50: 11.4ms`, `p95: 48.19ms`.

---

## 11. Production Deployment Readiness & 12. Remaining Action Plan

**Overall Status: `NOT READY`**

### Ordered Action Plan to Reach `READY FOR CONTROLLED PILOT` → `READY FOR PRODUCTION`
1. **Critical:** Provision Cloud SQL PostgreSQL, configure `SQL_*` secrets, push Drizzle schema, apply `drizzle/0001..0008.sql`, and verify live RLS cross-branch isolation with two separate branch staff accounts.
2. **Critical:** Set persistent production secrets (`SESSION_SIGNING_SECRET`, `DOCUMENT_STORAGE_KEY`, `ANALYZER_INGEST_KEY`, `PAYMENT_GATEWAY_KEY_ID`, `PAYMENT_GATEWAY_KEY_SECRET`, `PAYMENT_GATEWAY_WEBHOOK_SECRET`, `BACKUP_BUCKET_URI`).
3. **High:** Execute the full 15-step synthetic patient journey against live Cloud SQL and verify DB rows, constraints, rollback behavior, and immutable triggers (`audit_logs`, `specimen_chain_of_custody`).
4. **High:** Add carefully scoped RLS policies for `users`, `role_invites`, `qualification_records`, and `favorite_tests` (ensuring `syncFirebaseUserToPg` still operates safely).
5. **High:** Complete live independent integration tests: INR 1.00 payment + refund webhook, physical analyzer HL7/ASTM transmission, physical Zebra/TSC barcode scan test, live DLT SMS / WhatsApp Cloud API delivery, and backup restore drill.
6. **Medium:** Generate `package-lock.json` and run `npm audit`; implement `React.lazy()` code splitting for portal modules; expand Hindi translations inside module sub-forms; run full manual Chrome/Safari/Edge/Firefox & mobile QA (360–414px).
