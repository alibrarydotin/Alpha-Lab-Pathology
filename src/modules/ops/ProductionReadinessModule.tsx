import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase';
import { useAppState } from '../../contexts/AppStateContext';

interface ReadinessCheck {
  id: string;
  category: string;
  label: string;
  status: 'PASS' | 'HOLD' | 'FAIL';
  critical: boolean;
  detail: string;
}

interface ReadinessResponse {
  ok: boolean;
  environment: string;
  generatedAt: string;
  gate: {
    verdict: 'GO' | 'HOLD';
    totalChecks: number;
    passedCount: number;
    holdCount: number;
    failCount: number;
    blockers: ReadinessCheck[];
  };
  checks: ReadinessCheck[];
  migrationCount: number;
  latestMigration: string | null;
  monitoring: {
    errorsCaptured: number;
    criticalErrors: number;
    securityEventsCaptured: number;
    securityAnomalies: Array<{ eventType: string; count5Min: number }>;
  };
}

interface MonitorFeedEvent {
  id: string;
  timestamp: string;
  severity: string;
  source?: string;
  eventType?: string;
  route?: string;
  message?: string;
  detail?: string;
}

interface BackupManifest {
  ok: boolean;
  backupBucketConfigured: boolean;
  migrationCount: number;
  aggregateSha256: string;
  migrations: Array<{ file: string; sha256: string; bytes: number }>;
}

export function ProductionReadinessModule() {
  const { demoMode } = useAppState();
  const [tab, setTab] = useState<'readiness' | 'monitoring' | 'integrations' | 'backup'>('readiness');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [readiness, setReadiness] = useState<ReadinessResponse | null>(null);
  const [errorsFeed, setErrorsFeed] = useState<MonitorFeedEvent[]>([]);
  const [securityFeed, setSecurityFeed] = useState<MonitorFeedEvent[]>([]);
  const [manifest, setManifest] = useState<BackupManifest | null>(null);

  // Interactive Analyzer HL7/ASTM verifier
  const [analyzerFormat, setAnalyzerFormat] = useState<'HL7' | 'ASTM' | 'CSV'>('HL7');
  const [analyzerInput, setAnalyzerInput] = useState(
    'MSH|^~\\&|ROCHE-COBAS|LAB-DEL-01|ALPHA-LIS|ALPHA-LAB|20261218120000||ORU^R01|MSG1001|P|2.5\rPID|1||ALP-P-2026-00001\rOBR|1|TRF-261218-0001|SMP-261218-0001\rOBX|1|NM|GLU^Glucose||142|mg/dL|70-110|H|||F',
  );
  const [analyzerOutput, setAnalyzerOutput] = useState<string | null>(null);

  // Interactive Thermal Printer Payload Builder
  const [printerLang, setPrinterLang] = useState<'ZPL' | 'EPL' | 'TSPL'>('ZPL');
  const [barcodeVal, setBarcodeVal] = useState('SMP-261218-0001');
  const [printerOutput, setPrinterOutput] = useState<string | null>(null);

  const loadReadiness = useCallback(async () => {
    if (demoMode) {
      setError('Sign in with an authenticated Super Admin or Central Admin account to run live server readiness checks.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [rRes, eRes, sRes, mRes] = await Promise.all([
        authFetch('/api/ops/readiness'),
        authFetch('/api/ops/monitoring/errors?limit=25'),
        authFetch('/api/ops/monitoring/security?limit=25'),
        authFetch('/api/ops/backup/manifest'),
      ]);
      if (!rRes.ok) {
        const j = (await rRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error || `Readiness check returned HTTP ${rRes.status}`);
      }
      setReadiness((await rRes.json()) as ReadinessResponse);
      if (eRes.ok) {
        const ej = (await eRes.json()) as { events: MonitorFeedEvent[] };
        setErrorsFeed(ej.events ?? []);
      }
      if (sRes.ok) {
        const sj = (await sRes.json()) as { events: MonitorFeedEvent[] };
        setSecurityFeed(sj.events ?? []);
      }
      if (mRes.ok) {
        setManifest((await mRes.json()) as BackupManifest);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch production readiness data.');
    } finally {
      setLoading(false);
    }
  }, [demoMode]);

  useEffect(() => {
    void loadReadiness();
  }, [loadReadiness]);

  const handleTestAnalyzer = async () => {
    setAnalyzerOutput(null);
    try {
      const res = await authFetch('/api/ops/analyzer/ingest', {
        method: 'POST',
        body: JSON.stringify({
          format: analyzerFormat,
          analyzerName: 'Verification Middleware',
          rawPayload: analyzerInput,
        }),
      });
      const json = await res.json();
      setAnalyzerOutput(JSON.stringify(json, null, 2));
    } catch (err) {
      setAnalyzerOutput(err instanceof Error ? err.message : 'Analyzer verification request failed.');
    }
  };

  const handleBuildThermalCommand = async () => {
    setPrinterOutput(null);
    try {
      const res = await authFetch('/api/ops/barcodes/thermal-command', {
        method: 'POST',
        body: JSON.stringify({
          barcodeValue: barcodeVal,
          patientName: 'Verification Sample',
          patientId: 'ALP-P-VERIFY',
          orderNumber: 'TRF-VERIFY-01',
          containerType: 'Lavender EDTA',
          sampleType: 'Whole Blood',
          collectedDate: '2026-12-18',
          branchCode: 'LAB-DEL-01',
          language: printerLang,
          dpi: 203,
          copies: 1,
        }),
      });
      const json = (await res.json()) as { command?: string; error?: string };
      setPrinterOutput(json.command || json.error || JSON.stringify(json, null, 2));
    } catch (err) {
      setPrinterOutput(err instanceof Error ? err.message : 'Thermal command generation failed.');
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="px-4 py-3.5 sm:px-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0284C7]" />
            Phase 09 — Production Readiness &amp; Integrations
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Live configuration checks, error/security feeds, HL7/ASTM verification, thermal printer payloads, and DR checksums.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadReadiness()}
          disabled={loading}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded hover:bg-slate-800 disabled:opacity-50 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Checks
        </button>
      </div>

      <div className="px-4 sm:px-5 pt-3 border-b border-slate-200 flex gap-2 overflow-x-auto">
        {(
          [
            { key: 'readiness', label: 'Launch Gate', icon: CheckCircle2 },
            { key: 'monitoring', label: 'Error & Security', icon: Activity },
            { key: 'integrations', label: 'HL7 / ASTM & Printer', icon: Cpu },
            { key: 'backup', label: 'Backup & Migrations', icon: Database },
          ] as const
        ).map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
              tab === key
                ? 'border-[#0284C7] text-[#0284C7]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {error && (
          <div className="bg-amber-50 border border-amber-200 rounded p-3 text-xs text-amber-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <span>{error}</span>
          </div>
        )}

        {tab === 'readiness' && readiness && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className={`p-3 rounded border ${readiness.gate.verdict === 'GO' ? 'bg-emerald-50 border-emerald-200' : 'bg-amber-50 border-amber-200'}`}>
                <div className="text-[11px] font-medium text-slate-600">Launch Verdict</div>
                <div className={`text-lg font-bold ${readiness.gate.verdict === 'GO' ? 'text-emerald-700' : 'text-amber-800'}`}>
                  {readiness.gate.verdict}
                </div>
              </div>
              <div className="p-3 rounded border border-slate-200 bg-slate-50">
                <div className="text-[11px] font-medium text-slate-600">Passed</div>
                <div className="text-lg font-bold text-slate-900 tabular-nums">
                  {readiness.gate.passedCount}/{readiness.gate.totalChecks}
                </div>
              </div>
              <div className="p-3 rounded border border-slate-200 bg-slate-50">
                <div className="text-[11px] font-medium text-slate-600">Critical Blockers</div>
                <div className="text-lg font-bold text-slate-900 tabular-nums">
                  {readiness.gate.blockers.length}
                </div>
              </div>
              <div className="p-3 rounded border border-slate-200 bg-slate-50">
                <div className="text-[11px] font-medium text-slate-600">SQL Migrations</div>
                <div className="text-lg font-bold text-slate-900 tabular-nums">
                  {readiness.migrationCount}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-xs min-w-[600px]">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-3 font-semibold">Category</th>
                    <th className="py-2 px-3 font-semibold">Check</th>
                    <th className="py-2 px-3 font-semibold">Status</th>
                    <th className="py-2 px-3 font-semibold">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {readiness.checks.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2 px-3 text-slate-500 whitespace-nowrap">{c.category}</td>
                      <td className="py-2 px-3 font-medium text-slate-900">
                        {c.label}
                        {c.critical && <span className="ml-1.5 text-[10px] font-semibold text-red-700">CRITICAL</span>}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${
                            c.status === 'PASS'
                              ? 'bg-emerald-100 text-emerald-800'
                              : c.status === 'FAIL'
                                ? 'bg-red-100 text-red-800'
                                : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {c.status}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-slate-600">{c.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'monitoring' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                Captured Server Errors (PII Redacted)
              </div>
              <div className="p-3 space-y-2 max-h-72 overflow-y-auto text-xs">
                {errorsFeed.length === 0 ? (
                  <p className="text-slate-500">No runtime errors captured in current server session.</p>
                ) : (
                  errorsFeed.map((e) => (
                    <div key={e.id} className="p-2 border border-slate-200 rounded bg-slate-50">
                      <div className="flex justify-between gap-2 font-mono text-[10px] text-slate-500">
                        <span>{e.severity} · {e.source}</span>
                        <span>{e.timestamp.slice(11, 19)}</span>
                      </div>
                      <div className="text-slate-800 mt-1 break-words">{e.message}</div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-red-600" />
                Security Events (PII Redacted)
              </div>
              <div className="p-3 space-y-2 max-h-72 overflow-y-auto text-xs">
                {securityFeed.length === 0 ? (
                  <p className="text-slate-500">No security anomalies captured in current server session.</p>
                ) : (
                  securityFeed.map((e) => (
                    <div key={e.id} className="p-2 border border-slate-200 rounded bg-slate-50">
                      <div className="flex justify-between gap-2 font-mono text-[10px] text-slate-500">
                        <span>{e.eventType}</span>
                        <span>{e.timestamp.slice(11, 19)}</span>
                      </div>
                      <div className="text-slate-800 mt-1 break-words">{e.detail}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'integrations' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="border border-slate-200 rounded-lg p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-[#0284C7]" />
                  HL7 v2.x / ASTM / CSV Parser Check
                </h4>
                <select
                  value={analyzerFormat}
                  onChange={(e) => setAnalyzerFormat(e.target.value as 'HL7' | 'ASTM' | 'CSV')}
                  className="text-xs border border-slate-200 rounded px-2 py-1"
                >
                  <option value="HL7">HL7 v2.x</option>
                  <option value="ASTM">ASTM E1381/E1394</option>
                  <option value="CSV">CSV</option>
                </select>
              </div>
              <textarea
                value={analyzerInput}
                onChange={(e) => setAnalyzerInput(e.target.value)}
                rows={4}
                className="w-full text-[11px] font-mono border border-slate-200 rounded p-2"
              />
              <button
                type="button"
                onClick={() => void handleTestAnalyzer()}
                className="px-3 py-1.5 text-xs font-semibold bg-[#0284C7] text-white rounded hover:bg-[#0369A1] cursor-pointer"
              >
                Verify Payload &amp; Generate ACK
              </button>
              {analyzerOutput && (
                <pre className="text-[10px] font-mono bg-slate-900 text-slate-100 rounded p-2.5 overflow-x-auto max-h-52">
                  {analyzerOutput}
                </pre>
              )}
            </div>

            <div className="border border-slate-200 rounded-lg p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Printer className="w-3.5 h-3.5 text-[#0284C7]" />
                  Thermal Barcode Printer Payload
                </h4>
                <select
                  value={printerLang}
                  onChange={(e) => setPrinterLang(e.target.value as 'ZPL' | 'EPL' | 'TSPL')}
                  className="text-xs border border-slate-200 rounded px-2 py-1"
                >
                  <option value="ZPL">ZPL II (Zebra)</option>
                  <option value="EPL">EPL2</option>
                  <option value="TSPL">TSPL (TSC)</option>
                </select>
              </div>
              <input
                type="text"
                value={barcodeVal}
                onChange={(e) => setBarcodeVal(e.target.value)}
                placeholder="Barcode value"
                className="w-full text-xs font-mono border border-slate-200 rounded px-2.5 py-1.5"
              />
              <button
                type="button"
                onClick={() => void handleBuildThermalCommand()}
                className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
              >
                Generate Raw Printer Command
              </button>
              {printerOutput && (
                <pre className="text-[10px] font-mono bg-slate-900 text-slate-100 rounded p-2.5 overflow-x-auto max-h-52">
                  {printerOutput}
                </pre>
              )}
            </div>
          </div>
        )}

        {tab === 'backup' && manifest && (
          <div className="space-y-3">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded text-xs space-y-1">
              <div><strong>Off-Site Backup Bucket Configured:</strong> {manifest.backupBucketConfigured ? 'Yes' : 'No (set BACKUP_BUCKET_URI)'}</div>
              <div className="font-mono text-[11px] break-all">
                <strong>Aggregate Migration SHA-256:</strong> {manifest.aggregateSha256}
              </div>
            </div>
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-xs min-w-[520px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2 px-3 font-semibold">Migration File</th>
                    <th className="py-2 px-3 font-semibold">Bytes</th>
                    <th className="py-2 px-3 font-semibold">SHA-256 Checksum</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {manifest.migrations.map((m) => (
                    <tr key={m.file}>
                      <td className="py-1.5 px-3 font-mono text-slate-800">{m.file}</td>
                      <td className="py-1.5 px-3 tabular-nums text-slate-600">{m.bytes}</td>
                      <td className="py-1.5 px-3 font-mono text-[11px] text-slate-500 break-all">{m.sha256}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
