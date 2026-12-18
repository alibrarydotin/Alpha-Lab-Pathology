/**
 * Server-side bounded Error & Security Monitoring ring buffers.
 * Automatically redacts PII, tokens, emails, phones, and IDs before storing.
 * No simulated events are ever seeded.
 */

import crypto from 'node:crypto';
import { redactPii } from '../../src/lib/phase09Logic.ts';

export type MonitorSeverity = 'INFO' | 'WARN' | 'ERROR' | 'CRITICAL';

export interface ErrorMonitorEvent {
  id: string;
  timestamp: string;
  severity: MonitorSeverity;
  source: string;
  route?: string;
  method?: string;
  statusCode?: number;
  message: string;
  actorRole?: string;
}

export type SecurityEventType =
  | 'RATE_LIMIT_HIT'
  | 'AUTH_FAILURE'
  | 'WEBHOOK_HMAC_INVALID'
  | 'ANALYZER_KEY_REJECTED'
  | 'FORBIDDEN_ACCESS'
  | 'SSRF_BLOCKED'
  | 'PATH_TRAVERSAL_BLOCKED'
  | 'UNCONFIGURED_PROD_INTEGRATION';

export interface SecurityMonitorEvent {
  id: string;
  timestamp: string;
  eventType: SecurityEventType;
  severity: MonitorSeverity;
  sourceIpHash: string;
  route: string;
  detail: string;
}

const MAX_BUFFER = 250;
const errorEvents: ErrorMonitorEvent[] = [];
const securityEvents: SecurityMonitorEvent[] = [];
const recentCounters = new Map<string, number[]>();

function hashIp(ip?: string): string {
  if (!ip) return 'unknown';
  return crypto.createHash('sha256').update(ip).digest('hex').slice(0, 12);
}

export function recordErrorEvent(input: {
  severity: MonitorSeverity;
  source: string;
  route?: string;
  method?: string;
  statusCode?: number;
  message: string;
  actorRole?: string;
}): void {
  errorEvents.unshift({
    id: `ERR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    timestamp: new Date().toISOString(),
    severity: input.severity,
    source: input.source.slice(0, 64),
    route: input.route ? redactPii(input.route).slice(0, 120) : undefined,
    method: input.method?.slice(0, 10),
    statusCode: input.statusCode,
    message: redactPii(input.message),
    actorRole: input.actorRole?.slice(0, 32),
  });
  if (errorEvents.length > MAX_BUFFER) errorEvents.length = MAX_BUFFER;
}

export function recordSecurityEvent(input: {
  eventType: SecurityEventType;
  severity: MonitorSeverity;
  ip?: string;
  route: string;
  detail: string;
}): void {
  const now = Date.now();
  const bucketKey = `${input.eventType}:${input.ip ?? 'unknown'}`;
  const stamps = (recentCounters.get(bucketKey) ?? []).filter((t) => now - t < 5 * 60_000);
  stamps.push(now);
  recentCounters.set(bucketKey, stamps);
  if (recentCounters.size > 2000) {
    recentCounters.clear();
  }

  securityEvents.unshift({
    id: `SEC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    timestamp: new Date().toISOString(),
    eventType: input.eventType,
    severity: stamps.length >= 10 ? 'CRITICAL' : input.severity,
    sourceIpHash: hashIp(input.ip),
    route: redactPii(input.route).slice(0, 120),
    detail: redactPii(input.detail),
  });
  if (securityEvents.length > MAX_BUFFER) securityEvents.length = MAX_BUFFER;
}

export function getErrorMonitorSnapshot(limit = 50): {
  totalCaptured: number;
  criticalCount: number;
  events: ErrorMonitorEvent[];
} {
  const cap = Math.max(1, Math.min(200, limit));
  return {
    totalCaptured: errorEvents.length,
    criticalCount: errorEvents.filter((e) => e.severity === 'CRITICAL' || e.severity === 'ERROR').length,
    events: errorEvents.slice(0, cap),
  };
}

export function getSecurityMonitorSnapshot(limit = 50): {
  totalCaptured: number;
  criticalCount: number;
  anomalies: Array<{ eventType: string; count5Min: number }>;
  events: SecurityMonitorEvent[];
} {
  const cap = Math.max(1, Math.min(200, limit));
  const fiveMinAgo = Date.now() - 5 * 60_000;
  const counts = new Map<string, number>();
  for (const ev of securityEvents) {
    if (new Date(ev.timestamp).getTime() >= fiveMinAgo) {
      counts.set(ev.eventType, (counts.get(ev.eventType) ?? 0) + 1);
    }
  }
  const anomalies: Array<{ eventType: string; count5Min: number }> = [];
  for (const [eventType, count5Min] of counts.entries()) {
    if (count5Min >= 5) anomalies.push({ eventType, count5Min });
  }

  return {
    totalCaptured: securityEvents.length,
    criticalCount: securityEvents.filter((e) => e.severity === 'CRITICAL').length,
    anomalies,
    events: securityEvents.slice(0, cap),
  };
}

let processHooksInstalled = false;
export function installProcessErrorHooks(): void {
  if (processHooksInstalled) return;
  processHooksInstalled = true;

  process.on('unhandledRejection', (reason) => {
    const msg = reason instanceof Error ? reason.message : String(reason);
    recordErrorEvent({
      severity: 'CRITICAL',
      source: 'process.unhandledRejection',
      message: msg,
    });
  });

  process.on('uncaughtExceptionMonitor', (err) => {
    recordErrorEvent({
      severity: 'CRITICAL',
      source: 'process.uncaughtException',
      message: err?.message || 'Uncaught exception',
    });
  });
}
