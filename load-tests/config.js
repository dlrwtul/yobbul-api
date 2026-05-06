/**
 * Shared thresholds, base URLs and helper utilities for all k6 load tests.
 */

export const BASE_URL     = __ENV.API_URL     || 'http://localhost:3002'
export const AUTH_URL     = __ENV.AUTH_URL    || 'http://localhost:3001'
export const TRACKING_URL = __ENV.TRACKING_URL || 'ws://localhost:3003/tracking'

// ── Global thresholds (applied to every scenario that imports this) ───────────
export const THRESHOLDS = {
  // P95 latency < 500 ms across all HTTP calls
  http_req_duration: ['p(95)<500'],
  // Error rate < 1 %
  http_req_failed:   ['rate<0.01'],
}

// ── Auth helper ───────────────────────────────────────────────────────────────
// Returns a Bearer token by calling the auth service.
// In load tests, use a pre-generated token to avoid hammering the auth service.

export const LOAD_TEST_TOKEN = __ENV.LOAD_TEST_TOKEN || 'eyJhbGciOiJSUzI1NiJ9.load-test'

export function authHeaders() {
  return {
    Authorization: `Bearer ${LOAD_TEST_TOKEN}`,
    'Content-Type': 'application/json',
  }
}

// ── Sample payloads ───────────────────────────────────────────────────────────

// Slight jitter so every VU doesn't send identical coordinates
export function estimatePayload() {
  const jitter = () => (Math.random() - 0.5) * 0.02   // ±0.01 degrees
  return JSON.stringify({
    pickup_lat:   14.6937 + jitter(),
    pickup_lng:  -17.4441 + jitter(),
    dropoff_lat:  14.6928 + jitter(),
    dropoff_lng: -17.4673 + jitter(),
    package_type: ['standard', 'fragile', 'food', 'document'][Math.floor(Math.random() * 4)],
    vehicle_type: ['moto', 'bicycle', 'car'][Math.floor(Math.random() * 3)],
  })
}

// ── Custom summary formatter ──────────────────────────────────────────────────

export function customSummary(data) {
  const passed = Object.entries(data.metrics)
    .every(([, m]) => m.thresholds ? Object.values(m.thresholds).every((t) => t.ok) : true)

  return {
    stdout: [
      '',
      '═══════════════════════════════════════════════════════',
      '  YOBBUL LOAD TEST SUMMARY',
      '═══════════════════════════════════════════════════════',
      `  Overall:     ${passed ? '✓ PASSED' : '✗ FAILED'}`,
      `  P95 latency: ${data.metrics.http_req_duration?.values?.['p(95)']?.toFixed(1) ?? 'N/A'} ms  (threshold: < 500 ms)`,
      `  Error rate:  ${((data.metrics.http_req_failed?.values?.rate ?? 0) * 100).toFixed(2)} %  (threshold: < 1 %)`,
      `  Requests:    ${data.metrics.http_reqs?.values?.count ?? 0}`,
      `  VUs peak:    ${data.metrics.vus_max?.values?.max ?? 0}`,
      '═══════════════════════════════════════════════════════',
      '',
    ].join('\n'),
  }
}
