/**
 * Phase 09 — Production Integration, Monitoring, Thermal Printing,
 * Clinical Report PDF, Real Payment/SMS/WhatsApp Dispatch & DR Manifest Router.
 *
 * ZERO simulated integrations: unconfigured external providers return honest
 * 503 NOT_CONFIGURED responses rather than fake success payloads.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { sql } from 'drizzle-orm';
import { pool, db } from '../../src/db/index.ts';
import { requireAuth, requireRoles, writeAuditLog, type AuthRequest } from '../../src/middleware/auth.ts';
import {
  buildClinicalReportPdfBuffer,
  buildHl7Ack,
  buildThermalBarcodeCommand,
  computePayloadIdempotencyKey,
  evaluateProductionLaunchGate,
  inrToPaise,
  isSafeOutboundHttpsUrl,
  parseAstmMessage,
  parseHl7Message,
  type ReadinessCheckItem,
} from '../../src/lib/phase09Logic.ts';
import { parseAnalyzerPayload } from '../../src/lib/lisLogic.ts';
import {
  getErrorMonitorSnapshot,
  getSecurityMonitorSnapshot,
  recordErrorEvent,
  recordSecurityEvent,
} from '../ops/monitoring.ts';
import type { UserRole } from '../../src/types/domain.ts';

export const phase09Router = Router();

const OPS_READ_ROLES: UserRole[] = ['SUPER_ADMIN', 'CENTRAL_ADMIN', 'QUALITY_MANAGER', 'COMPLIANCE'];
const ADMIN_ONLY_ROLES: UserRole[] = ['SUPER_ADMIN', 'CENTRAL_ADMIN'];
const CLINICAL_ROLES: UserRole[] = [
  'SUPER_ADMIN',
  'CENTRAL_ADMIN',
  'LAB_TECHNICIAN',
  'PHLEBOTOMIST',
  'SAMPLE_ACCESSION',
  'COLLECTION_CENTRE',
  'RECEPTION',
  'PATHOLOGIST',
  'CONSULTING_PATHOLOGIST',
];

function timingSafeCompare(aRaw: string, bRaw: string): boolean {
  const a = Buffer.from(aRaw, 'utf8');
  const b = Buffer.from(bRaw, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getMigrationManifest(): Array<{ file: string; sha256: string; bytes: number }> {
  const drizzleDir = path.resolve(process.cwd(), 'drizzle');
  if (!fs.existsSync(drizzleDir)) return [];
  return fs
    .readdirSync(drizzleDir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((file) => {
      const fullPath = path.resolve(drizzleDir, file);
      if (!fullPath.startsWith(drizzleDir + path.sep)) {
        throw new Error('Invalid migration path.');
      }
      const raw = fs.readFileSync(fullPath);
      return {
        file,
        sha256: crypto.createHash('sha256').update(raw).digest('hex'),
        bytes: raw.byteLength,
      };
    });
}

// ---------------------------------------------------------------------------
// 1. Live Production Readiness Report (Honest — Never Fakes Ready State)
// ---------------------------------------------------------------------------

phase09Router.get(
  '/ops/readiness',
  requireAuth,
  requireRoles(OPS_READ_ROLES),
  async (_req: AuthRequest, res) => {
    const dbConfigured = Boolean(process.env.SQL_HOST && process.env.SQL_DB_NAME && process.env.SQL_USER);
    let dbConnected = false;
    let dbLatencyMs: number | null = null;
    if (dbConfigured) {
      const t0 = Date.now();
      try {
        await db.execute(sql`SELECT 1`);
        dbConnected = true;
        dbLatencyMs = Date.now() - t0;
      } catch (err) {
        recordErrorEvent({
          severity: 'ERROR',
          source: 'ops.readiness.db',
          message: err instanceof Error ? err.message : 'Database connectivity probe failed.',
        });
      }
    }

    const pgKeyId = Boolean(process.env.PAYMENT_GATEWAY_KEY_ID);
    const pgSecret = Boolean(process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET);
    const pgApiSecret = Boolean(process.env.PAYMENT_GATEWAY_KEY_SECRET);
    const smsReady = Boolean(process.env.SMS_PROVIDER_URL && process.env.SMS_API_KEY && process.env.SMS_DLT_ENTITY_ID);
    const waReady = Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
    const emailReady = Boolean(process.env.EMAIL_PROVIDER_URL && process.env.EMAIL_API_KEY);
    const analyzerKey = Boolean(process.env.ANALYZER_INGEST_KEY);
    const storageKey = Boolean(process.env.DOCUMENT_STORAGE_KEY && process.env.DOCUMENT_STORAGE_KEY.length >= 16);
    const sessionSecret = Boolean(process.env.SESSION_SIGNING_SECRET && process.env.SESSION_SIGNING_SECRET.length >= 16);
    const backupUri = Boolean(process.env.BACKUP_BUCKET_URI);
    const mapsKey = Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY);

    const checks: ReadinessCheckItem[] = [
      {
        id: 'db-connectivity',
        category: 'Database',
        label: 'PostgreSQL / Cloud SQL Connectivity',
        status: dbConnected ? 'PASS' : 'HOLD',
        critical: true,
        detail: dbConnected
          ? `Connected (${dbLatencyMs}ms ping).`
          : dbConfigured
            ? 'SQL_HOST configured but ping failed.'
            : 'SQL_HOST not configured. Provision Cloud SQL and apply migrations 0001..0008.',
      },
      {
        id: 'session-secret',
        category: 'Security',
        label: 'Session & Barcode Signing Secret',
        status: sessionSecret ? 'PASS' : 'HOLD',
        critical: true,
        detail: sessionSecret
          ? 'SESSION_SIGNING_SECRET configured.'
          : 'Using ephemeral per-boot secret; set persistent SESSION_SIGNING_SECRET before launch.',
      },
      {
        id: 'doc-storage-key',
        category: 'Storage',
        label: 'AES-256-GCM Document Storage Key',
        status: storageKey ? 'PASS' : 'HOLD',
        critical: true,
        detail: storageKey
          ? 'DOCUMENT_STORAGE_KEY configured (>=16 chars).'
          : 'Missing DOCUMENT_STORAGE_KEY; encrypted archival storage disabled.',
      },
      {
        id: 'analyzer-key',
        category: 'Integrations',
        label: 'Analyzer Ingest Key (HL7/ASTM)',
        status: analyzerKey ? 'PASS' : 'HOLD',
        critical: true,
        detail: analyzerKey
          ? 'ANALYZER_INGEST_KEY configured for timing-safe auth.'
          : 'Set ANALYZER_INGEST_KEY before connecting lab instrument middleware.',
      },
      {
        id: 'payment-gateway',
        category: 'Payments',
        label: 'Payment Gateway Live Credentials',
        status: pgKeyId && pgSecret && pgApiSecret ? 'PASS' : 'HOLD',
        critical: true,
        detail:
          pgKeyId && pgSecret && pgApiSecret
            ? 'Key ID, API Secret, and Webhook HMAC secret configured.'
            : 'Missing PAYMENT_GATEWAY_KEY_ID, PAYMENT_GATEWAY_KEY_SECRET, or PAYMENT_GATEWAY_WEBHOOK_SECRET.',
      },
      {
        id: 'sms-dlt',
        category: 'Communications',
        label: 'SMS Gateway & TRAI DLT Registration',
        status: smsReady ? 'PASS' : 'HOLD',
        critical: false,
        detail: smsReady
          ? 'SMS provider URL, API key, and DLT Entity ID configured.'
          : 'Missing SMS_PROVIDER_URL, SMS_API_KEY, or SMS_DLT_ENTITY_ID.',
      },
      {
        id: 'whatsapp-cloud',
        category: 'Communications',
        label: 'WhatsApp Business Cloud API',
        status: waReady ? 'PASS' : 'HOLD',
        critical: false,
        detail: waReady
          ? 'WhatsApp access token and phone number ID configured.'
          : 'Missing WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID.',
      },
      {
        id: 'email-provider',
        category: 'Communications',
        label: 'Transactional Email Provider',
        status: emailReady ? 'PASS' : 'HOLD',
        critical: false,
        detail: emailReady
          ? 'Email provider URL and API key configured.'
          : 'Missing EMAIL_PROVIDER_URL or EMAIL_API_KEY.',
      },
      {
        id: 'backup-dr',
        category: 'Backup & DR',
        label: 'Automated Off-Site Backup Target',
        status: backupUri ? 'PASS' : 'HOLD',
        critical: true,
        detail: backupUri
          ? 'BACKUP_BUCKET_URI configured.'
          : 'Missing BACKUP_BUCKET_URI; configure Cloud SQL automated backups + PITR + restore drill.',
      },
      {
        id: 'google-maps',
        category: 'Maps',
        label: 'Google Maps Locator API Key',
        status: mapsKey ? 'PASS' : 'HOLD',
        critical: false,
        detail: mapsKey
          ? 'VITE_GOOGLE_MAPS_API_KEY configured.'
          : 'Optional browser-restricted key not set; locator falls back to directory list.',
      },
    ];

    const gate = evaluateProductionLaunchGate(checks);
    const migrations = getMigrationManifest();
    const errors = getErrorMonitorSnapshot(10);
    const security = getSecurityMonitorSnapshot(10);

    const poolStats =
      typeof (pool as { totalCount?: number }).totalCount === 'number'
        ? {
            total: (pool as { totalCount: number }).totalCount,
            idle: (pool as { idleCount?: number }).idleCount ?? 0,
            waiting: (pool as { waitingCount?: number }).waitingCount ?? 0,
          }
        : null;

    res.json({
      ok: true,
      environment: process.env.NODE_ENV || 'development',
      generatedAt: new Date().toISOString(),
      gate,
      checks,
      poolStats,
      migrationCount: migrations.length,
      latestMigration: migrations[migrations.length - 1]?.file ?? null,
      monitoring: {
        errorsCaptured: errors.totalCaptured,
        criticalErrors: errors.criticalCount,
        securityEventsCaptured: security.totalCaptured,
        securityAnomalies: security.anomalies,
      },
    });
  },
);

// ---------------------------------------------------------------------------
// 2. Live Error & Security Monitoring Feeds (Admin Only)
// ---------------------------------------------------------------------------

phase09Router.get('/ops/monitoring/errors', requireAuth, requireRoles(ADMIN_ONLY_ROLES), (req, res) => {
  const limit = Number(req.query.limit ?? 50);
  res.json({ ok: true, ...getErrorMonitorSnapshot(Number.isFinite(limit) ? limit : 50) });
});

phase09Router.get('/ops/monitoring/security', requireAuth, requireRoles(ADMIN_ONLY_ROLES), (req, res) => {
  const limit = Number(req.query.limit ?? 50);
  res.json({ ok: true, ...getSecurityMonitorSnapshot(Number.isFinite(limit) ? limit : 50) });
});

// ---------------------------------------------------------------------------
// 3. Real Backup / Migration Integrity Manifest (Admin Only)
// ---------------------------------------------------------------------------

phase09Router.get('/ops/backup/manifest', requireAuth, requireRoles(ADMIN_ONLY_ROLES), (_req, res) => {
  try {
    const migrations = getMigrationManifest();
    const aggregateHash = crypto
      .createHash('sha256')
      .update(migrations.map((m) => `${m.file}:${m.sha256}`).join('\n'))
      .digest('hex');

    res.json({
      ok: true,
      backupBucketConfigured: Boolean(process.env.BACKUP_BUCKET_URI),
      migrationCount: migrations.length,
      aggregateSha256: aggregateHash,
      migrations,
      policy: {
        targetRpoMinutes: 60,
        targetRtoMinutes: 240,
        restoreDrillFrequencyDays: 90,
      },
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    recordErrorEvent({
      severity: 'ERROR',
      source: 'ops.backup.manifest',
      message: err instanceof Error ? err.message : 'Failed to compute migration manifest.',
    });
    res.status(500).json({ ok: false, error: 'Failed to generate backup manifest.' });
  }
});

// ---------------------------------------------------------------------------
// 4. Production Analyzer Integration (HL7 v2.x ACK + ASTM E1381/E1394 + CSV)
// ---------------------------------------------------------------------------

const AnalyzerIngestSchema = z.object({
  format: z.enum(['HL7', 'ASTM', 'CSV']),
  analyzerName: z.string().trim().min(1).max(80).default('Lab Analyzer'),
  rawPayload: z.string().min(1).max(200_000),
});

phase09Router.post('/ops/analyzer/ingest', (req, res) => {
  const configuredKey = process.env.ANALYZER_INGEST_KEY;
  if (!configuredKey) {
    if (process.env.NODE_ENV === 'production') {
      recordSecurityEvent({
        eventType: 'UNCONFIGURED_PROD_INTEGRATION',
        severity: 'CRITICAL',
        ip: req.ip,
        route: '/api/ops/analyzer/ingest',
        detail: 'Production analyzer ingest attempted without ANALYZER_INGEST_KEY.',
      });
      res.status(503).json({ ok: false, error: 'ANALYZER_INGEST_KEY must be configured in production.' });
      return;
    }
  } else {
    const provided = req.header('x-analyzer-key') || '';
    if (!timingSafeCompare(provided, configuredKey)) {
      recordSecurityEvent({
        eventType: 'ANALYZER_KEY_REJECTED',
        severity: 'WARN',
        ip: req.ip,
        route: '/api/ops/analyzer/ingest',
        detail: 'Invalid x-analyzer-key rejected on analyzer ingest endpoint.',
      });
      res.status(401).json({ ok: false, error: 'Unauthorized analyzer ingest key.' });
      return;
    }
  }

  const parsedBody = AnalyzerIngestSchema.safeParse(req.body ?? {});
  if (!parsedBody.success) {
    res.status(400).json({ ok: false, error: parsedBody.error.issues[0]?.message || 'Invalid analyzer payload.' });
    return;
  }

  const { format, analyzerName, rawPayload } = parsedBody.data;
  const idempotencyKey = computePayloadIdempotencyKey(format, rawPayload);

  if (format === 'HL7') {
    const hl7 = parseHl7Message(rawPayload);
    const ack = buildHl7Ack({
      originalControlId: hl7.messageControlId,
      accepted: hl7.ok,
      sendingApp: hl7.sendingApp,
      sendingFacility: hl7.sendingFacility,
      errorMessage: hl7.errors[0],
    });
    res.status(hl7.ok ? 200 : 422).json({
      ok: hl7.ok,
      format,
      analyzerName,
      idempotencyKey,
      messageControlId: hl7.messageControlId,
      patientId: hl7.patientId,
      orderNumber: hl7.orderNumber,
      parsedCount: hl7.observations.length,
      observations: hl7.observations,
      errors: hl7.errors,
      hl7Ack: ack,
      receivedAt: new Date().toISOString(),
    });
    return;
  }

  if (format === 'ASTM') {
    const astm = parseAstmMessage(rawPayload);
    res.status(astm.ok ? 200 : 422).json({
      ok: astm.ok,
      format,
      analyzerName,
      idempotencyKey,
      instrumentName: astm.instrumentName,
      patientId: astm.patientId,
      checksumVerified: astm.checksumVerified,
      parsedCount: astm.observations.length,
      observations: astm.observations,
      errors: astm.errors,
      receivedAt: new Date().toISOString(),
    });
    return;
  }

  const csvRows = parseAnalyzerPayload('CSV', rawPayload);
  res.status(csvRows.length > 0 ? 200 : 422).json({
    ok: csvRows.length > 0,
    format,
    analyzerName,
    idempotencyKey,
    parsedCount: csvRows.length,
    observations: csvRows,
    receivedAt: new Date().toISOString(),
  });
});

// ---------------------------------------------------------------------------
// 5. Industrial Thermal Barcode Printer Command Generator (ZPL/EPL/TSPL)
// ---------------------------------------------------------------------------

const ThermalCommandSchema = z.object({
  barcodeValue: z.string().trim().min(3).max(40),
  patientName: z.string().trim().min(1).max(60),
  patientId: z.string().trim().min(1).max(32),
  orderNumber: z.string().trim().min(1).max(32),
  containerType: z.string().trim().min(1).max(40),
  sampleType: z.string().trim().min(1).max(40),
  collectedDate: z.string().trim().min(4).max(20),
  branchCode: z.string().trim().min(2).max(16),
  language: z.enum(['ZPL', 'EPL', 'TSPL']).default('ZPL'),
  dpi: z.union([z.literal(203), z.literal(300)]).default(203),
  copies: z.number().int().min(1).max(20).default(1),
});

phase09Router.post(
  '/ops/barcodes/thermal-command',
  requireAuth,
  requireRoles(CLINICAL_ROLES),
  async (req: AuthRequest, res) => {
    const parsed = ThermalCommandSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid label parameters.' });
      return;
    }

    try {
      const command = buildThermalBarcodeCommand(parsed.data);
      if (req.dbUser) {
        await writeAuditLog({
          user: req.dbUser,
          action: 'BARCODE_THERMAL_COMMAND_GENERATED',
          entityType: 'specimens',
          entityId: parsed.data.barcodeValue,
          summary: `Generated ${parsed.data.language} thermal payload (${parsed.data.copies} copies)`,
        });
      }
      res.json({
        ok: true,
        language: parsed.data.language,
        dpi: parsed.data.dpi,
        copies: parsed.data.copies,
        command,
        note: 'Dispatch this raw payload to your local Zebra/TSC print bridge (TCP 9100 or WebUSB/QZ Tray).',
      });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to build printer command.' });
    }
  },
);

// ---------------------------------------------------------------------------
// 6. Clinical Pathology Report Binary PDF 1.4 Generator (Signed & Integrity Hashed)
// ---------------------------------------------------------------------------

const ClinicalReportPdfSchema = z.object({
  orgName: z.string().trim().min(1).max(80).default('ALPHA LAB PATHOLOGY'),
  orgLegalName: z.string().trim().min(1).max(120).default('Alpha Lab Pathology Diagnostics Pvt. Ltd.'),
  performingLabName: z.string().trim().min(1).max(100),
  performingLabAddress: z.string().trim().min(1).max(180),
  isNablAccreditedVerified: z.boolean().default(false),
  nablCertificateNumber: z.string().trim().max(40).optional(),
  reportNumber: z.string().trim().min(1).max(40),
  orderNumber: z.string().trim().min(1).max(40),
  barcodeValue: z.string().trim().min(1).max(40),
  department: z.string().trim().min(1).max(60),
  testName: z.string().trim().min(1).max(120),
  sampleType: z.string().trim().min(1).max(60),
  patientName: z.string().trim().min(1).max(100),
  patientId: z.string().trim().min(1).max(40),
  patientAgeSex: z.string().trim().min(1).max(40),
  referredBy: z.string().trim().min(1).max(100).default('Self'),
  collectedAt: z.string().trim().min(1).max(40),
  receivedAt: z.string().trim().min(1).max(40),
  reportedAt: z.string().trim().min(1).max(40),
  parameters: z
    .array(
      z.object({
        code: z.string().trim().min(1).max(32),
        label: z.string().trim().min(1).max(80),
        value: z.string().trim().max(64),
        unit: z.string().trim().max(32).optional(),
        referenceRange: z.string().trim().max(64).optional(),
        flag: z.string().trim().max(24).optional(),
      }),
    )
    .min(1)
    .max(120),
  interpretation: z.string().trim().max(600).optional(),
  pathologistName: z.string().trim().min(2).max(100),
  pathologistQualification: z.string().trim().min(2).max(100),
  councilRegNo: z.string().trim().min(4).max(40),
  versionNumber: z.number().int().min(1).default(1),
  amendmentReason: z.string().trim().max(240).optional(),
});

phase09Router.post(
  '/ops/reports/pdf',
  requireAuth,
  requireRoles(['PATHOLOGIST', 'CONSULTING_PATHOLOGIST', 'SUPER_ADMIN', 'CENTRAL_ADMIN']),
  (req: AuthRequest, res) => {
    const parsed = ClinicalReportPdfSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid clinical report payload.' });
      return;
    }

    try {
      const { buffer, sha256, pageCount } = buildClinicalReportPdfBuffer(parsed.data);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${parsed.data.reportNumber.replace(/[^A-Za-z0-9\-_]/g, '')}.pdf"`);
      res.setHeader('X-Report-SHA256', sha256);
      res.setHeader('X-Report-Pages', String(pageCount));
      res.send(buffer);
    } catch (err) {
      res.status(422).json({ ok: false, error: err instanceof Error ? err.message : 'PDF generation failed.' });
    }
  },
);

// ---------------------------------------------------------------------------
// 7. Real Production SMS (TRAI DLT), WhatsApp Cloud API & Email Dispatcher
// ---------------------------------------------------------------------------

const CommsDispatchSchema = z.object({
  channel: z.enum(['SMS', 'WHATSAPP', 'EMAIL']),
  to: z.string().trim().min(5).max(120),
  subject: z.string().trim().max(160).optional(),
  body: z.string().trim().min(1).max(1600),
  templateId: z.string().trim().max(80).optional(),
});

phase09Router.post(
  '/ops/comms/dispatch',
  requireAuth,
  requireRoles(['SUPER_ADMIN', 'CENTRAL_ADMIN', 'ACCOUNTS', 'RECEPTION', 'PATHOLOGIST', 'CONSULTING_PATHOLOGIST']),
  async (req: AuthRequest, res) => {
    const parsed = CommsDispatchSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid message payload.' });
      return;
    }

    const { channel, to, subject, body, templateId } = parsed.data;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      if (channel === 'SMS') {
        const providerUrl = process.env.SMS_PROVIDER_URL;
        const apiKey = process.env.SMS_API_KEY;
        const entityId = process.env.SMS_DLT_ENTITY_ID;
        if (!providerUrl || !apiKey || !entityId) {
          res.status(503).json({
            ok: false,
            error: 'SMS production provider is not configured (requires SMS_PROVIDER_URL, SMS_API_KEY, SMS_DLT_ENTITY_ID).',
          });
          return;
        }
        const urlCheck = isSafeOutboundHttpsUrl(providerUrl);
        if (!urlCheck.safe) {
          recordSecurityEvent({
            eventType: 'SSRF_BLOCKED',
            severity: 'CRITICAL',
            ip: req.ip,
            route: '/api/ops/comms/dispatch',
            detail: `Blocked unsafe SMS_PROVIDER_URL: ${urlCheck.reason}`,
          });
          res.status(400).json({ ok: false, error: `Blocked outbound SMS URL: ${urlCheck.reason}` });
          return;
        }

        const resp = await fetch(providerUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            to,
            message: body,
            dlt_entity_id: entityId,
            dlt_sender_id: process.env.SMS_DLT_SENDER_ID || undefined,
            dlt_template_id: templateId || undefined,
          }),
          signal: controller.signal,
        });
        res.status(resp.ok ? 200 : 502).json({
          ok: resp.ok,
          channel,
          providerStatus: resp.status,
          dispatchedAt: new Date().toISOString(),
        });
        return;
      }

      if (channel === 'WHATSAPP') {
        const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
        const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
        if (!accessToken || !phoneNumberId) {
          res.status(503).json({
            ok: false,
            error: 'WhatsApp Business Cloud API is not configured (requires WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID).',
          });
          return;
        }
        const base = process.env.WHATSAPP_GRAPH_URL || 'https://graph.facebook.com/v20.0';
        const graphUrl = `${base.replace(/\/$/, '')}/${encodeURIComponent(phoneNumberId)}/messages`;
        const urlCheck = isSafeOutboundHttpsUrl(graphUrl);
        if (!urlCheck.safe) {
          recordSecurityEvent({
            eventType: 'SSRF_BLOCKED',
            severity: 'CRITICAL',
            ip: req.ip,
            route: '/api/ops/comms/dispatch',
            detail: `Blocked unsafe WHATSAPP_GRAPH_URL: ${urlCheck.reason}`,
          });
          res.status(400).json({ ok: false, error: `Blocked outbound WhatsApp URL: ${urlCheck.reason}` });
          return;
        }

        const digits = to.replace(/\D/g, '');
        const resp = await fetch(graphUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: digits,
            type: templateId ? 'template' : 'text',
            ...(templateId
              ? { template: { name: templateId, language: { code: 'en' } } }
              : { text: { preview_url: false, body } }),
          }),
          signal: controller.signal,
        });
        res.status(resp.ok ? 200 : 502).json({
          ok: resp.ok,
          channel,
          providerStatus: resp.status,
          dispatchedAt: new Date().toISOString(),
        });
        return;
      }

      // EMAIL
      const emailUrl = process.env.EMAIL_PROVIDER_URL;
      const emailKey = process.env.EMAIL_API_KEY;
      if (!emailUrl || !emailKey) {
        res.status(503).json({
          ok: false,
          error: 'Email production provider is not configured (requires EMAIL_PROVIDER_URL and EMAIL_API_KEY).',
        });
        return;
      }
      const urlCheck = isSafeOutboundHttpsUrl(emailUrl);
      if (!urlCheck.safe) {
        recordSecurityEvent({
          eventType: 'SSRF_BLOCKED',
          severity: 'CRITICAL',
          ip: req.ip,
          route: '/api/ops/comms/dispatch',
          detail: `Blocked unsafe EMAIL_PROVIDER_URL: ${urlCheck.reason}`,
        });
        res.status(400).json({ ok: false, error: `Blocked outbound Email URL: ${urlCheck.reason}` });
        return;
      }

      const resp = await fetch(emailUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${emailKey}`,
        },
        body: JSON.stringify({
          to,
          subject: subject || 'ALPHA LAB PATHOLOGY Notification',
          text: body,
        }),
        signal: controller.signal,
      });
      res.status(resp.ok ? 200 : 502).json({
        ok: resp.ok,
        channel,
        providerStatus: resp.status,
        dispatchedAt: new Date().toISOString(),
      });
    } catch (err) {
      recordErrorEvent({
        severity: 'ERROR',
        source: `ops.comms.${channel.toLowerCase()}`,
        message: err instanceof Error ? err.message : 'Outbound provider request failed.',
      });
      res.status(502).json({ ok: false, error: 'Outbound communication provider failed or timed out.' });
    } finally {
      clearTimeout(timeout);
    }
  },
);

// ---------------------------------------------------------------------------
// 8. Real Production Razorpay-Compatible Order Creation (Zero Fake Orders)
// ---------------------------------------------------------------------------

const ProductionOrderSchema = z.object({
  invoiceNumber: z.string().trim().min(3).max(60),
  amountInr: z.number().positive().max(1_000_000),
  currency: z.literal('INR').default('INR'),
});

phase09Router.post(
  '/ops/payments/create-production-order',
  requireAuth,
  async (req: AuthRequest, res) => {
    const keyId = process.env.PAYMENT_GATEWAY_KEY_ID;
    const keySecret = process.env.PAYMENT_GATEWAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      res.status(503).json({
        ok: false,
        gatewayConfigured: false,
        error: 'Live payment gateway credentials missing (PAYMENT_GATEWAY_KEY_ID and PAYMENT_GATEWAY_KEY_SECRET required).',
      });
      return;
    }

    const parsed = ProductionOrderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || 'Invalid order request.' });
      return;
    }

    let amountPaise: number;
    try {
      amountPaise = inrToPaise(parsed.data.amountInr);
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Invalid INR amount.' });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const basicAuth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const resp = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Basic ${basicAuth}`,
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: parsed.data.currency,
          receipt: parsed.data.invoiceNumber.slice(0, 40),
          notes: {
            source: 'ALPHA_LAB_PATHOLOGY',
            invoiceNumber: parsed.data.invoiceNumber,
          },
        }),
        signal: controller.signal,
      });
      if (!resp.ok) {
        recordErrorEvent({
          severity: 'ERROR',
          source: 'ops.payments.createOrder',
          statusCode: resp.status,
          message: `Gateway rejected order creation with HTTP ${resp.status}.`,
        });
        res.status(502).json({ ok: false, error: `Payment gateway rejected order (HTTP ${resp.status}).` });
        return;
      }
      const gatewayOrder = (await resp.json()) as { id: string; amount: number; currency: string; status: string };
      res.json({
        ok: true,
        gatewayConfigured: true,
        orderId: gatewayOrder.id,
        amountPaise: gatewayOrder.amount,
        currency: gatewayOrder.currency,
        status: gatewayOrder.status,
        keyId,
      });
    } catch (err) {
      recordErrorEvent({
        severity: 'ERROR',
        source: 'ops.payments.createOrder',
        message: err instanceof Error ? err.message : 'Gateway request failed.',
      });
      res.status(502).json({ ok: false, error: 'Payment gateway request failed or timed out.' });
    } finally {
      clearTimeout(timeout);
    }
  },
);
