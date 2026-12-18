import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { foundationRouter } from './server/routes/foundation.ts';
import { masterDataRouter } from './server/routes/masterData.ts';
import {
  patientTrfRouter,
  settleGatewayPaymentByWebhook,
} from './server/routes/patientTrf.ts';
import { specimensRouter } from './server/routes/specimens.ts';
import { lisRouter } from './server/routes/lis.ts';
import { financeCommsRouter } from './server/routes/financeComms.ts';
import { phase07Router } from './server/routes/phase07.ts';
import { phase08Router } from './server/routes/phase08.ts';
import { phase09Router } from './server/routes/phase09.ts';
import {
  installProcessErrorHooks,
  recordErrorEvent,
  recordSecurityEvent,
} from './server/ops/monitoring.ts';
import { requireAuth } from './src/middleware/auth.ts';

installProcessErrorHooks();

const PORT = 3000;
const app = express();
const EPHEMERAL_BARCODE_SECRET = crypto.randomBytes(32).toString('hex');

app.set('trust proxy', 1);

// Capture raw body for HMAC-SHA256 payment webhook verification (keep global limit tight at 1mb;
// private document upload routes define their own authenticated limits inside patientTrfRouter).
const defaultJsonParser = express.json({
  limit: '1mb',
  verify: (req, _res, buf) => {
    (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
  },
});

app.use((req, res, next) => {
  if (
    req.method === 'POST' &&
    (req.path === '/api/patients/documents' ||
      req.path === '/api/trf/orders' ||
      /^\/api\/lis\/cases\/\d+\/images$/.test(req.path))
  ) {
    next();
    return;
  }
  defaultJsonParser(req, res, next);
});

// In-memory sliding-window rate limiter per IP with bounded cleanup
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function rateLimit(maxRequests: number, windowMs: number) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const key = `${req.ip ?? 'unknown'}:${req.path}`;
    const now = Date.now();
    if (rateBuckets.size > 5000) {
      for (const [k, v] of rateBuckets.entries()) {
        if (v.resetAt < now) rateBuckets.delete(k);
      }
    }
    const existing = rateBuckets.get(key);
    if (!existing || existing.resetAt < now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (existing.count >= maxRequests) {
      recordSecurityEvent({
        eventType: 'RATE_LIMIT_HIT',
        severity: 'WARN',
        ip: req.ip,
        route: req.path,
        detail: `Exceeded ${maxRequests} requests per ${Math.round(windowMs / 1000)}s.`,
      });
      res.status(429).json({
        ok: false,
        error: 'Rate limit exceeded. Please wait before retrying.',
      });
      return;
    }
    existing.count += 1;
    next();
  };
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'ALPHA LAB PATHOLOGY Unified Platform',
    timestamp: new Date().toISOString(),
  });
});

// Phase 01 (Auth, RBAC/PBAC, Sessions, Audit, Admin), Phase 02 (22 Master Data), Phase 03 (Patient, TRF, Docs, Billing)
app.use('/api', rateLimit(240, 60_000), foundationRouter);
app.use('/api', rateLimit(240, 60_000), masterDataRouter);
app.use('/api', rateLimit(240, 60_000), patientTrfRouter);
app.use('/api', rateLimit(240, 60_000), specimensRouter);
app.use('/api', rateLimit(240, 60_000), lisRouter);
app.use('/api', rateLimit(240, 60_000), financeCommsRouter);
app.use('/api', rateLimit(240, 60_000), phase07Router);
app.use('/api', rateLimit(180, 60_000), phase08Router);
app.use('/api', rateLimit(180, 60_000), phase09Router);

// Generate deterministic signed accession / specimen barcode metadata (Authenticated)
app.post('/api/barcodes/issue', rateLimit(60, 60_000), requireAuth, (req, res) => {
  const { trfNumber, branchCode, sampleType } = req.body as {
    trfNumber?: string;
    branchCode?: string;
    sampleType?: string;
  };

  if (!trfNumber || !branchCode || typeof trfNumber !== 'string' || typeof branchCode !== 'string') {
    res.status(400).json({ ok: false, error: 'trfNumber and branchCode are required.' });
    return;
  }

  const cleanTrf = trfNumber.replace(/[^A-Z0-9-]/gi, '').toUpperCase().slice(0, 24);
  const cleanBranch = branchCode.replace(/[^A-Z0-9-]/gi, '').toUpperCase().slice(0, 12);
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const barcodeValue = `ALP-${cleanBranch}-${suffix}`;
  const signingSecret = process.env.SESSION_SIGNING_SECRET || EPHEMERAL_BARCODE_SECRET;
  const integrityToken = crypto
    .createHmac('sha256', signingSecret)
    .update(`${barcodeValue}:${cleanTrf}`)
    .digest('hex')
    .slice(0, 12)
    .toUpperCase();

  res.json({
    ok: true,
    barcodeValue,
    trfNumber: cleanTrf,
    sampleType: typeof sampleType === 'string' ? sampleType.slice(0, 80) : 'Whole Blood / Serum',
    integrityToken,
    issuedAt: new Date().toISOString(),
  });
});

// Payment order creation (Authenticated, never leaks private gateway secrets)
app.post('/api/payments/create-order', rateLimit(30, 60_000), requireAuth, (req, res) => {
  const { invoiceId, amountInr, currency = 'INR' } = req.body as {
    invoiceId?: string;
    amountInr?: number;
    currency?: string;
  };

  if (!invoiceId || typeof amountInr !== 'number' || amountInr <= 0) {
    res.status(400).json({ ok: false, error: 'Valid invoiceId and positive amountInr are required.' });
    return;
  }

  const gatewayConfigured = Boolean(
    process.env.PAYMENT_GATEWAY_KEY_ID && process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET,
  );

  if (!gatewayConfigured && process.env.NODE_ENV === 'production') {
    recordSecurityEvent({
      eventType: 'UNCONFIGURED_PROD_INTEGRATION',
      severity: 'CRITICAL',
      ip: req.ip,
      route: '/api/payments/create-order',
      detail: 'Production payment order blocked because gateway credentials are missing.',
    });
    res.status(503).json({
      ok: false,
      gatewayConfigured: false,
      error: 'Payment gateway is not configured in production.',
    });
    return;
  }

  const orderId = `ORD-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  res.json({
    ok: true,
    gatewayConfigured,
    orderId,
    invoiceId,
    amountInr,
    currency,
    keyId: process.env.PAYMENT_GATEWAY_KEY_ID || null,
    notice: gatewayConfigured
      ? 'Gateway order initialized. Final settlement awaits verified webhook signature.'
      : 'Payment gateway secrets are not yet configured in environment; online checkout cannot settle until PAYMENT_GATEWAY_KEY_ID and PAYMENT_GATEWAY_WEBHOOK_SECRET are set.',
  });
});

// Payment Gateway HMAC-SHA256 Webhook Verification
app.post('/api/payments/webhook', rateLimit(120, 60_000), async (req, res) => {
  const secret = process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET;
  const signature = req.header('x-razorpay-signature') || req.header('x-webhook-signature');

  if (!secret) {
    res.status(503).json({
      ok: false,
      error: 'PAYMENT_GATEWAY_WEBHOOK_SECRET is not configured on the server.',
    });
    return;
  }

  if (!signature) {
    res.status(401).json({ ok: false, error: 'Missing webhook signature header.' });
    return;
  }

  const rawBody = (req as express.Request & { rawBody?: Buffer }).rawBody;
  if (!rawBody) {
    res.status(400).json({ ok: false, error: 'Missing raw request payload.' });
    return;
  }

  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);

  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    recordSecurityEvent({
      eventType: 'WEBHOOK_HMAC_INVALID',
      severity: 'CRITICAL',
      ip: req.ip,
      route: '/api/payments/webhook',
      detail: 'Invalid payment webhook HMAC-SHA256 signature rejected.',
    });
    res.status(403).json({ ok: false, error: 'Invalid webhook HMAC signature.' });
    return;
  }

  const body = (req.body ?? {}) as {
    gatewayOrderId?: string;
    orderId?: string;
    referenceNo?: string;
    paymentId?: string;
    amountInr?: number;
  };
  const gatewayOrderId = body.gatewayOrderId || body.orderId;
  const referenceNo = body.referenceNo || body.paymentId || `WH-${Date.now()}`;
  let settlement: { matched: boolean; receiptNumber?: string; invoiceNumber?: string } = { matched: false };

  if (gatewayOrderId && typeof gatewayOrderId === 'string') {
    try {
      settlement = await settleGatewayPaymentByWebhook({
        gatewayOrderId: gatewayOrderId.slice(0, 80),
        referenceNo: String(referenceNo).slice(0, 80),
        amountInr: typeof body.amountInr === 'number' ? body.amountInr : undefined,
      });
    } catch (err) {
      console.error('Webhook settlement update failed:', err instanceof Error ? err.message : 'unknown');
    }
  }

  res.json({
    ok: true,
    verified: true,
    settlement,
    receivedAt: new Date().toISOString(),
  });
});

// Analyzer ASTM / HL7 / CSV normalization endpoint
app.post('/api/analyzer/parse', rateLimit(60, 60_000), (req, res) => {
  const configuredKey = process.env.ANALYZER_INGEST_KEY;
  if (!configuredKey && process.env.NODE_ENV === 'production') {
    res.status(503).json({ ok: false, error: 'ANALYZER_INGEST_KEY must be configured in production.' });
    return;
  }
  if (configuredKey) {
    const providedKey = req.header('x-analyzer-key') || '';
    const a = Buffer.from(providedKey);
    const b = Buffer.from(configuredKey);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      recordSecurityEvent({
        eventType: 'ANALYZER_KEY_REJECTED',
        severity: 'WARN',
        ip: req.ip,
        route: '/api/analyzer/parse',
        detail: 'Unauthorized analyzer ingest key rejected.',
      });
      res.status(401).json({ ok: false, error: 'Unauthorized analyzer ingest key.' });
      return;
    }
  }

  const { format, rawPayload, analyzerName } = req.body as {
    format?: 'CSV' | 'HL7' | 'ASTM';
    rawPayload?: string;
    analyzerName?: string;
  };

  if (!rawPayload || typeof rawPayload !== 'string' || rawPayload.trim().length === 0) {
    res.status(400).json({ ok: false, error: 'Analyzer payload string is required.' });
    return;
  }

  const lines = rawPayload
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 100);

  const parsedResults: Array<{
    barcode: string;
    analyteCode: string;
    value: string;
    unit: string;
    flag: 'NORMAL' | 'LOW' | 'HIGH' | 'CRITICAL';
  }> = [];

  for (const line of lines) {
    if (format === 'HL7' && line.startsWith('OBX|')) {
      const parts = line.split('|');
      parsedResults.push({
        barcode: parts[2] || 'UNMAPPED',
        analyteCode: (parts[3] || 'PARAM').split('^')[0].slice(0, 24),
        value: (parts[5] || '').slice(0, 32),
        unit: (parts[6] || '').slice(0, 24),
        flag: parts[8] === 'HH' || parts[8] === 'LL' ? 'CRITICAL' : parts[8] === 'H' ? 'HIGH' : parts[8] === 'L' ? 'LOW' : 'NORMAL',
      });
    } else if (format === 'ASTM' && line.startsWith('R|')) {
      const parts = line.split('|');
      parsedResults.push({
        barcode: 'ASTM-BATCH',
        analyteCode: (parts[2] || 'PARAM').replace(/\^+/g, '').slice(0, 24),
        value: (parts[3] || '').slice(0, 32),
        unit: (parts[4] || '').slice(0, 24),
        flag: parts[6] === 'HH' || parts[6] === 'LL' ? 'CRITICAL' : parts[6] === 'H' ? 'HIGH' : parts[6] === 'L' ? 'LOW' : 'NORMAL',
      });
    } else {
      const cols = line.split(',').map((c) => c.trim());
      if (cols.length >= 3 && cols[0].toLowerCase() !== 'barcode') {
        parsedResults.push({
          barcode: cols[0].slice(0, 40),
          analyteCode: cols[1].slice(0, 24),
          value: cols[2].slice(0, 32),
          unit: (cols[3] || '').slice(0, 24),
          flag: cols[4] === 'CRITICAL' ? 'CRITICAL' : cols[4] === 'HIGH' ? 'HIGH' : cols[4] === 'LOW' ? 'LOW' : 'NORMAL',
        });
      }
    }
  }

  res.json({
    ok: true,
    analyzerName: typeof analyzerName === 'string' ? analyzerName.slice(0, 80) : 'Lab Analyzer',
    format: format || 'CSV',
    parsedCount: parsedResults.length,
    parsedResults,
    processedAt: new Date().toISOString(),
  });
});

// Safe global error middleware (never exposes stack traces or secrets to clients)
app.use((err: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  recordErrorEvent({
    severity: 'ERROR',
    source: 'express.errorMiddleware',
    route: req.path,
    method: req.method,
    statusCode: 500,
    message: err?.message || 'Unhandled server error.',
  });
  if (res.headersSent) return;
  res.status(500).json({ ok: false, error: 'An unexpected server error occurred.' });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ALPHA LAB PATHOLOGY server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
