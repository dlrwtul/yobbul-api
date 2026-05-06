/**
 * Load scenario: POST /api/v1/orders/estimate
 * Target: 100 concurrent virtual users
 * SLA: P95 < 500 ms, error rate < 1 %
 *
 * Run:
 *   k6 run load-tests/estimate.js
 *   k6 run --out json=results/estimate.json load-tests/estimate.js
 */

import http   from 'k6/http'
import { check, sleep } from 'k6'
import { Trend, Rate, Counter } from 'k6/metrics'
import { htmlReport } from 'https://raw.githubusercontent.com/benc-uk/k6-reporter/main/dist/bundle.js'
import { textSummary }  from 'https://jslib.k6.io/k6-summary/0.0.1/index.js'
import { BASE_URL, THRESHOLDS, authHeaders, estimatePayload, customSummary } from './config.js'

// ── Custom metrics ────────────────────────────────────────────────────────────

const estimateDuration = new Trend('estimate_duration', true)
const estimateErrors   = new Rate('estimate_errors')
const aiRequests       = new Counter('estimate_from_ai')

// ── Scenario ──────────────────────────────────────────────────────────────────

export const options = {
  scenarios: {
    estimate_load: {
      executor:         'ramping-vus',
      startVUs:         0,
      stages: [
        { duration: '30s', target: 25  },   // ramp-up
        { duration: '60s', target: 100 },   // ramp-up to full load
        { duration: '120s', target: 100 },  // steady state
        { duration: '30s', target: 0   },   // ramp-down
      ],
      gracefulRampDown: '10s',
    },
  },

  thresholds: {
    ...THRESHOLDS,
    // Tighter threshold on the estimate endpoint specifically
    estimate_duration:      ['p(95)<500', 'p(99)<800'],
    estimate_errors:        ['rate<0.01'],
  },
}

// ── Main VU logic ─────────────────────────────────────────────────────────────

export default function () {
  const res = http.post(
    `${BASE_URL}/api/v1/orders/estimate`,
    estimatePayload(),
    {
      headers: authHeaders(),
      tags:    { endpoint: 'estimate' },
    },
  )

  // Record metrics
  estimateDuration.add(res.timings.duration)

  const ok = check(res, {
    'status is 200':              (r) => r.status === 200,
    'response has final_price':   (r) => {
      try { return JSON.parse(r.body).final_price > 0 } catch { return false }
    },
    'response has eta_min':       (r) => {
      try { return JSON.parse(r.body).eta_min > 0 } catch { return false }
    },
    'latency < 500 ms':           (r) => r.timings.duration < 500,
  })

  estimateErrors.add(!ok)

  // Track how often the AI pricing engine is used
  try {
    const body = JSON.parse(res.body)
    if (body.from_ai) aiRequests.add(1)
  } catch { /* ignore */ }

  sleep(0.5 + Math.random())   // 0.5 – 1.5 s think time
}

// ── Reports ───────────────────────────────────────────────────────────────────

export function handleSummary(data) {
  return {
    'results/estimate-report.html': htmlReport(data, { title: 'Estimate Load Test' }),
    'results/estimate-summary.txt': textSummary(data, { indent: ' ', enableColors: false }),
    ...customSummary(data),
  }
}
