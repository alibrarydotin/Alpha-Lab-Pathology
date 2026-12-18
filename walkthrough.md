# Security Summary

**Reviewed Files**: 64
**Issues Resolved**: 4

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Missing Role Check on Patient/Billing Reads | `server/routes/patientTrf.ts` | 441–1459 | Eight GET endpoints for patients, history, private documents, TRF orders, discounts, invoices, and dues checked sign-in only without excluding `PATIENT` accounts. | Critical | Fixed | Added explicit staff/clinician role checks (`requireRoles`) excluding `PATIENT` on all eight endpoints. |
| Missing Role Check on Specimen & Logistics Routes | `server/routes/specimens.ts` | 141–975 | Five specimen, barcode scan, label print, custody, and manifest routes checked sign-in only without enforcing lab-operations roles. | Critical | Fixed | Applied `requireRoles([...LAB_OPS_ROLES])` to all five routes. |
| Default Branch Scope Inherited by Patients | `src/middleware/auth.ts` | 238 | `withRlsTransaction` always added `primaryBranchId` (defaulting to `'LAB-DEL-01'`) to `app.allowed_branch_ids`, including for newly registered `PATIENT` accounts. | Critical | Fixed | Restricted `PATIENT` accounts in `app.allowed_branch_ids` to `user.assignedBranchIds` only. |
| Unchecked External Manifest Link | `src/components/lis/WsiViewer.tsx` | 652 | External scanner manifest anchor rendered `href` directly from record metadata without checking URL scheme on the client. | High | Fixed | Guarded the anchor with `isSafeExternalTileUrl(...)` so only safe external links render. |
| Database RLS Coverage on Account Tables | `drizzle/0001..0008.sql` | — | 22 of 80 PostgreSQL tables (including `users`, `role_invites`, `qualification_records`, and `favorite_tests`) do not yet have row-level security enabled. | High | Needs Follow-Up | Documented in `PHASE_10_SYSTEM_AUDIT_REPORT.md` to add after Cloud SQL provisioning while preserving pre-RLS auth sync. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server.ts`, `server/routes/phase09.ts`, `.env.example` | Private secrets stay strictly in server-side `process.env`; unconfigured production payment and analyzer endpoints fail with `503`. |
| Outbound Request Safety | `src/lib/phase09Logic.ts`, `server/routes/phase09.ts` | SMS, WhatsApp, and email dispatchers require HTTPS and block loopback, private, and cloud-metadata hosts. |
| Encrypted Document Storage | `src/lib/phase09Logic.ts` | AES-256-GCM encryption/decryption with SHA-256 integrity checks and `path.resolve` directory confinement. |
| Report & Audit Integrity | `src/lib/lisLogic.ts`, `src/lib/phase09Logic.ts` | Only council-registered pathologists can sign reports (AI and staff blocked); clinical PDFs embed SHA-256 digests and honest NABL status. |
| Log Hygiene | `server/ops/monitoring.ts`, `src/lib/phase09Logic.ts` | Error and security monitoring feeds automatically redact emails, phone numbers, PAN IDs, and Bearer tokens. |
| Firestore Rules | `firestore.rules` | Passes `eslint firestore.rules` cleanly with no syntax or rule-security lint errors. |

## PoC Verification

### Patient Access to Staff PHI Endpoints & Default Branch RLS Scope

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Role Authorization & Default Branch Scope Leak |
| Impact | Critical |
| Affected File | `server/routes/patientTrf.ts:441`, `server/routes/specimens.ts:141`, `src/middleware/auth.ts:238` |
| Test Scenario | Self-registered `PATIENT` account (`assignedBranchIds: []`) requests `GET /api/patients`, `GET /api/patients/documents/1/download`, or `GET /api/specimens/bootstrap` |

#### How It Was Fixed
Added explicit `requireRoles` middleware excluding `PATIENT` on all 8 patient/TRF/document/billing read routes in `patientTrf.ts` and all 5 specimen/logistics routes in `specimens.ts`, and removed default `primaryBranchId` from `app.allowed_branch_ids` when `user.role === 'PATIENT'`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Authenticated `PATIENT` calls `GET /api/patients` or `GET /api/specimens/bootstrap` | Token verified by `requireAuth` |
| 2 | Request hits `requireRoles([...PATIENT_TRF_READ_ROLES])` / `requireRoles([...LAB_OPS_ROLES])` | `PATIENT` is absent from allowed role list → **HTTP 403 Forbidden** |
| 3 | Even if any future handler enters `withRlsTransaction` for a `PATIENT` | `app.allowed_branch_ids` is `''` (never `'LAB-DEL-01'`) |

#### Conclusion
**Fix Verified** - Self-registered `PATIENT` accounts are blocked at both the Express route layer and the PostgreSQL RLS session context layer.

### Unsafe External Manifest URL Rendering in WSI Viewer

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated Dynamic Anchor URL |
| Impact | High |
| Affected File | `src/components/lis/WsiViewer.tsx:644` |
| Test Scenario | Slide record contains `externalTileManifestUrl: "javascript:alert(1)"` |

#### How It Was Fixed
Imported `isSafeExternalTileUrl` into `WsiViewer.tsx` and conditioned the external manifest anchor render on it, matching server-side validation in `server/routes/lis.ts:1283`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Record with `externalTileManifestUrl: "javascript:alert(1)"` reaches `WsiViewer` | Component evaluates render condition |
| 2 | `isSafeExternalTileUrl("javascript:alert(1)")` checks scheme and host allowlist | Returns `false` |
| 3 | Anchor element is not rendered in the DOM | **Handled Safely** |

#### Conclusion
**Fix Verified** - Unsafe URL schemes and private-network targets cannot render as clickable links in the slide viewer.
