# ALPHA LAB PATHOLOGY — Unified Diagnostic Network Platform

Production-oriented multi-location **LIMS + LIS + ERP + CRM + Franchise + Patient & Doctor Portal + QMS (ISO 15189:2022)** web platform for ALPHA LAB PATHOLOGY (India).

## Core Architecture

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, `@vis.gl/react-google-maps`, Firebase Web Modular SDK (`firebase/auth`, `firebase/firestore`).
- **Backend (`server.ts`)**: Node.js + Express (`tsx` dev / native Node `start`) on port `3000` serving Vite in development and `dist/` in production, plus stateless signed barcode issuance (`/api/barcodes/issue`), payment order creation (`/api/payments/create-order`), HMAC-SHA256 webhook verification (`/api/payments/webhook`), and ASTM/HL7/CSV analyzer parsing (`/api/analyzer/parse`).
- **Security & Rules (`firestore.rules`)**: Eight-Pillar hardened Firestore Security Rules with fail-closed role & branch checks, immutable `auditLogs`, `roleInvites` onboarding (preventing `CENTRAL_ADMIN` from minting `SUPER_ADMIN`), `healthPackages`, `testCatalog`, and DPDP consent tracking.

## Implementation Status Matrix (Verified Audit)

### Fully Functional (End-to-End Working Logic)
- **Public Website & Centre Locator**: Tests catalogue, methods, packages, offers, centre search/pincode check, interactive Google Maps locator (`@vis.gl/react-google-maps` + `AdvancedMarker`), TRF booking validation with DPDP consent, masked sample tracking, and financial release gate preview.
- **Unified Auth & 17-Role RBAC**: Live Firebase Google Sign-In (`alibrary.in@gmail.com` bootstrapped as `SUPER_ADMIN`), pre-assigned `roleInvites` onboarding synced with Firestore rules, 17-role grouped Login Hub, branch isolation, MFA gate for privileged roles, and inline sandbox role switcher.
- **Network Admin Console (4 Tabs)**: Admins/Staff/Roles invites & edits, Tests Catalogue CRUD (`testCatalog`), Health Packages CRUD (`healthPackages` synced live to Public Site), and Branch provisioning + multi-lab test-specific NABL scope toggles.
- **Backend Express APIs**: `/api/health`, `/api/barcodes/issue` (ephemeral CSPRNG or `SESSION_SIGNING_SECRET`), `/api/payments/create-order`, `/api/payments/webhook` (HMAC-SHA256 fail-closed), and `/api/analyzer/parse` (HL7/ASTM/CSV with optional `ANALYZER_INGEST_KEY` verification).
- **Clinical & Business Guardrails (Tested via Vitest)**: `NON_REPEATABLE` specimen rejection block, billing screenshot non-settlement enforcement, emergency medical override, test-specific performing-lab NABL scope checks, DPDP consent validation, and 17-role permission matrix.

### Partially Implemented (UI + Local/Client Sync or Partial Firestore Hydration)
- **LIMS/LIS Operational Queues, Specialty Workstations, Billing Ledger, QMS & Franchise Consoles**: Interactive workflows and Firestore write calls (`specimens`, `labResults`, `invoices`, `qmsRecords`, `franchiseApplications`, `branches`, `accreditedScopes`) are wired for verified staff accounts, **but initial login hydration currently loads only `branches`, `testCatalog`, `healthPackages`, `users`, and `roleInvites` from Firestore**; operational queues fall back to the isolated Demo Sandbox snapshot (`src/data/networkCatalog.ts`) until full Firestore query hydration and live data seeding are completed.
- **Payment Gateway Settlement**: Order creation and HMAC-SHA256 webhook verification routes exist, but live checkout UI SDK integration and server-to-Firestore settlement update require setting gateway credentials and a privileged backend integration (or Cloud Function).
- **MFA Gate**: Currently provides a session confirmation step inside `PortalShell` rather than hardware/TOTP enrollment via Firebase Auth Multi-Factor.
- **HR Competency Roster**: Displays static competency reference rows (Firestore staff competency subcollection not yet wired).

### Still Pending
- Real-time SMS/WhatsApp/Email dispatch (`NOTIFICATION_API_KEY`) for critical panic alerts & report delivery.
- File storage integration (Firebase Storage / S3) for uploaded prescriptions, microscopy images, and franchise legal vault PDFs.
- Whole-Slide Imaging (WSI) viewer integration with physical slide scanners.
- Dedicated GST invoice PDF export and monthly automated Doctor Service Statement PDFs.
- Live Firestore rules emulator automated tests (`@firebase/rules-unit-testing`).

## Running Locally

```bash
npm install
npm run dev         # Starts Express + Vite on http://localhost:3000
npm test            # Runs 17 Vitest unit, RBAC & safety tests
npm run lint        # TypeScript check (tsc --noEmit)
npm run lint:rules  # Firebase security rules linter
npm run build       # Builds production frontend into dist/
npm start           # Serves production build via server.ts
```
