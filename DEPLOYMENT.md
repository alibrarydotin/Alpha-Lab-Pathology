# Deployment, Operations & DR Runbook — ALPHA LAB PATHOLOGY

## 1. Prerequisites & Environment Secrets
Configure all required keys in `.env` (or your hosting secret manager). **Never commit secrets to source control.**

| Variable | Required for Launch | Purpose |
|---|---|---|
| `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` | **YES** | PostgreSQL / Cloud SQL runtime connection pool |
| `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` | **YES** | Migration-only privileges (`drizzle-kit`) |
| `SESSION_SIGNING_SECRET` | **YES** | Persistent HMAC secret (>=16 chars) for signed barcode integrity tokens |
| `DOCUMENT_STORAGE_KEY` | **YES** | 64-hex-char (32-byte) AES-256-GCM key for encrypted document storage |
| `ANALYZER_INGEST_KEY` | **YES** | Shared secret (`x-analyzer-key`) for HL7/ASTM/CSV middleware uploads |
| `PAYMENT_GATEWAY_KEY_ID`, `PAYMENT_GATEWAY_KEY_SECRET`, `PAYMENT_GATEWAY_WEBHOOK_SECRET` | **YES** | Live Razorpay-compatible order creation & HMAC-SHA256 webhook verification |
| `BACKUP_BUCKET_URI` | **YES** | Automated off-site backup bucket URI for Cloud SQL exports & PITR verification |
| `SMS_PROVIDER_URL`, `SMS_API_KEY`, `SMS_DLT_ENTITY_ID`, `SMS_DLT_SENDER_ID` | Recommended | Indian TRAI DLT-compliant SMS dispatch (HTTPS only) |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_GRAPH_URL` | Recommended | Meta WhatsApp Business Cloud API |
| `EMAIL_PROVIDER_URL`, `EMAIL_API_KEY` | Recommended | Transactional HTTPS email delivery |
| `VITE_GOOGLE_MAPS_API_KEY` | Optional | HTTP-referrer-restricted Google Maps JS API key |
| `ERROR_WEBHOOK_URL` | Optional | External error/alert escalation webhook |
| `BOOTSTRAP_ADMIN_EMAIL` | **YES** | Verified Google email granted initial `SUPER_ADMIN` role |

## 2. Database Provisioning & Migrations (0001–0008)
1. Provision PostgreSQL 15+ (Cloud SQL recommended with TLS, automated daily backups, and Point-in-Time Recovery enabled).
2. Push schema and apply all Row-Level Security (RLS) + Phase 09 composite/partial performance indexes **in order**:
   ```bash
   npx drizzle-kit push --config=src/db/drizzle.config.ts
   psql "$DATABASE_ADMIN_URL" -f drizzle/0001_rls_and_audit.sql
   psql "$DATABASE_ADMIN_URL" -f drizzle/0002_phase03_rls.sql
   psql "$DATABASE_ADMIN_URL" -f drizzle/0003_phase04_rls.sql
   psql "$DATABASE_ADMIN_URL" -f drizzle/0004_phase05_rls.sql
   psql "$DATABASE_ADMIN_URL" -f drizzle/0005_phase06_rls.sql
   psql "$DATABASE_ADMIN_URL" -f drizzle/0006_phase07_rls.sql
   psql "$DATABASE_ADMIN_URL" -f drizzle/0007_phase08_rls.sql
   psql "$DATABASE_ADMIN_URL" -f drizzle/0008_phase09_indexes_and_rls.sql
   ```
3. Verify migration integrity SHA-256 checksums via `GET /api/ops/backup/manifest` (requires `SUPER_ADMIN` / `CENTRAL_ADMIN`).

## 3. Build, Test, Rules & Start
```bash
npm run lint
npm run lint:rules
npm test
npm run build
NODE_ENV=production npm start
```
The Express server binds strictly to `0.0.0.0:3000`, serves `/dist`, enforces rate limits, refuses unconfigured production payment/analyzer calls with HTTP `503`, and exposes `/api/health` and `/api/ops/readiness`.

## 4. Load Testing
Run the repeatable concurrent load harness against staging before go-live:
```bash
npm run test:load -- https://<staging-host>/api/health 200 20
```
Target SLOs: `errorRatePercent = 0%`, `p95Ms < 250ms` on `/api/health`, `p95Ms < 800ms` on DB-backed reads.

## 5. Independent Integration Verification Checklist
1. **Analyzer Middleware (HL7 v2.x / ASTM E1381/E1394)**: Configure lab middleware to POST signed frames with `x-analyzer-key` to `/api/ops/analyzer/ingest`. Confirm `MSA|AA` ACK for HL7 and `checksumVerified: true` for framed ASTM.
2. **Thermal Barcode Printers (Zebra ZPL II / EPL2 / TSC TSPL)**: Call `/api/ops/barcodes/thermal-command`, forward raw payload over TCP `9100` (or QZ Tray / local print bridge), and verify laser-scanner readability on real specimen tubes.
3. **Payment Gateway**: Set live keys, register webhook URL `https://<prod-host>/api/payments/webhook`, run a real INR 1.00 live test payment + refund, and confirm HMAC-verified settlement.
4. **SMS / WhatsApp / Email**: Send live test messages through `/api/ops/comms/dispatch` with approved DLT/Meta templates and verify carrier delivery receipts.
5. **Firebase Security Rules**: Run `npm run lint:rules`, deploy rules via `deploy_firebase`, and execute the Dirty Dozen rules tests in Firebase Rules Simulator.

## 6. Backup, Disaster Recovery & Rollback
- **Targets**: RPO <= 60 minutes (Cloud SQL PITR + automated WAL archiving); RTO <= 240 minutes.
- **Automated Backup Verification**:
  ```bash
  pg_dump --format=custom --no-owner --file="alpha_lab_$(date +%Y%m%d_%H%M).dump"
  pg_restore --list alpha_lab_*.dump | head -n 40
  ```
- **Restore Drill**: Every 90 days, restore the latest snapshot into an isolated staging DB, run `psql -c "SELECT count(*) FROM audit_logs;"`, verify `GET /api/ops/readiness`, and record the drill date in QMS.
- **Rollback**: Redeploy previous immutable container tag; schema migrations in `drizzle/0001..0008` are additive/idempotent (`IF NOT EXISTS`).

## 7. Monitoring & Incident Response
- Review `GET /api/ops/monitoring/errors` and `GET /api/ops/monitoring/security` (PII-redacted feeds with automatic burst anomaly flags).
- Route critical webhook/auth/DB failures to your external SIEM/paging webhook (`ERROR_WEBHOOK_URL`).
- Critical medical values **must never** be delayed by billing holds, gateway outages, or notification queue retries.
