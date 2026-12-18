# Deployment & Operations Runbook — ALPHA LAB PATHOLOGY

## 1. Environment Variables
Configure the secrets documented in `.env.example` in your hosting environment (never commit real secrets to source control):
- `APP_URL`: Public HTTPS origin where the service is hosted.
- `VITE_GOOGLE_MAPS_API_KEY`: Browser-restricted Google Maps JavaScript API key (restricted to HTTP referrers and Maps JS API).
- `PAYMENT_GATEWAY_KEY_ID` & `PAYMENT_GATEWAY_WEBHOOK_SECRET`: Server-side payment gateway credentials used exclusively in `server.ts`.
- `ANALYZER_INGEST_KEY`: Shared secret header (`x-analyzer-key`) for laboratory instrument middleware uploads.
- `SESSION_SIGNING_SECRET`: Secret key used for barcode integrity HMAC tokens.

## 2. Build & Start
```bash
npm run build
npm start
```
The Express server binds to port `3000`, serves `/dist`, and exposes `/api/health`, `/api/barcodes/issue`, `/api/payments/create-order`, `/api/payments/webhook`, and `/api/analyzer/parse`.

## 3. Firebase Security Rules & Indexes
Validate and deploy Firestore rules before going live:
```bash
npm run lint:rules
```
Ensure staff/clinical role provisioning in Firestore `users/{uid}` is administered exclusively by verified `SUPER_ADMIN` accounts and tested against the Firebase Rules Simulator for cross-branch and privilege-escalation cases.
