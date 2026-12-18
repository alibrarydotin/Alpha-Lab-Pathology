/**
 * Phase 09 Repeatable HTTP Load-Test Harness.
 * Run: npm run test:load -- http://127.0.0.1:3000/api/health 100 10
 * Arguments: [url] [totalRequests] [concurrency]
 */

import { computeLatencyPercentiles } from '../src/lib/phase09Logic.ts';

const targetUrl = process.argv[2] || 'http://127.0.0.1:3000/api/health';
const totalRequests = Math.max(1, Math.min(2000, Number(process.argv[3] || 50)));
const concurrency = Math.max(1, Math.min(100, Number(process.argv[4] || 10)));

async function run() {
  console.log(`Load check: ${totalRequests} requests (${concurrency} concurrent) -> ${targetUrl}`);
  const latencies: number[] = [];
  let errors = 0;
  let rateLimited = 0;
  let nextIdx = 0;
  const startedAt = Date.now();

  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= totalRequests) break;
      const t0 = performance.now();
      try {
        const res = await fetch(targetUrl, { signal: AbortSignal.timeout(5000) });
        latencies.push(performance.now() - t0);
        if (res.status === 429) rateLimited += 1;
        else if (!res.ok) errors += 1;
      } catch {
        latencies.push(performance.now() - t0);
        errors += 1;
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const elapsedSec = Math.max(0.001, (Date.now() - startedAt) / 1000);
  const stats = computeLatencyPercentiles(latencies, errors);

  console.log(
    JSON.stringify(
      {
        targetUrl,
        totalRequests,
        concurrency,
        throughputRps: Number((totalRequests / elapsedSec).toFixed(2)),
        rateLimited429: rateLimited,
        ...stats,
      },
      null,
      2,
    ),
  );

  if (errors > 0) {
    process.exitCode = 1;
  }
}

void run();
