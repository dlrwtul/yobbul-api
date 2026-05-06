/**
 * Combined load scenario:
 *   - 100 VUs ramping on POST /api/v1/orders/estimate
 *   - 50  VUs holding WebSocket connections on /tracking
 *
 * Both scenarios run simultaneously with shared thresholds.
 * A single HTML report is generated at results/combined-report.html.
 *
 * Run:
 *   k6 run load-tests/combined.js
 *   k6 run --out json=results/combined.json load-tests/combined.js
 *
 * Required env vars (optional overrides):
 *   API_URL          default: http://localhost:3002
 *   TRACKING_URL     default: ws://localhost:3003/tracking
 *   LOAD_TEST_TOKEN  a pre-issued JWT for load test users
 */

import http         from 'k6/http'
import ws           from 'k6/ws'
import { check, sleep } from 'k6'
import { Trend, Rate, Counter } from 'k6/metrics'
import { htmlReport }  from 'https://raw.githubusercontent.com/benc-uk/k6-reporter/main/dist/bundle.js'
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.0.1/index.js'
import {
  BASE_URL, TRACKING_URL, THRESHOLDS,
  authHeaders, estimatePayload, LOAD_TEST_TOKEN, customSummary,
} from './config.js'

// ── Custom metrics ────────────────────────────────────────────────────────────

const estimateDuration  = new Trend('estimate_duration',    true)
const estimateErrors    = new Rate('estimate_errors')
const wsConnectDuration = new Trend('ws_connect_duration',  true)
const wsErrors          = new Rate('ws_errors')
const wsMessages        = new Counter('ws_messages_received')

// ── Scenarios ─────────────────────────────────────────────────────────────────

export const options = {
  scenarios: {
    // ── HTTP: estimate endpoint ───────────────────────────────────────────────
    estimate_http: {
      executor:         'ramping-vus',
      exec:             'runEstimate',
      startVUs:         0,
      stages: [
        { duration: '30s',  target: 20  },
        { duration: '60s',  target: 100 },
        { duration: '120s', target: 100 },
        { duration: '30s',  target: 0   },
      ],
      gracefulRampDown: '10s',
    },

    // ── WebSocket: tracking gateway ───────────────────────────────────────────
    tracking_ws: {
      executor:         'ramping-vus',
      exec:             'runTracking',
      startVUs:         0,
      stages: [
        { duration: '20s',  target: 10 },
        { duration: '60s',  target: 50 },
        { duration: '120s', target: 50 },
        { duration: '20s',  target: 0  },
      ],
      gracefulRampDown: '10s',
    },
  },

  thresholds: {
    // Global SLAs
    ...THRESHOLDS,

    // Per-endpoint SLAs
    estimate_duration:   ['p(95)<500', 'p(99)<800'],
    estimate_errors:     ['rate<0.01'],
    ws_connect_duration: ['p(95)<500'],
    ws_errors:           ['rate<0.01'],
  },
}

// ── VU function: HTTP estimate ────────────────────────────────────────────────

export function runEstimate() {
  const res = http.post(
    `${BASE_URL}/api/v1/orders/estimate`,
    estimatePayload(),
    {
      headers: authHeaders(),
      tags:    { scenario: 'estimate_http' },
    },
  )

  estimateDuration.add(res.timings.duration)

  const ok = check(res, {
    'estimate: status 200':              (r) => r.status === 200,
    'estimate: has final_price':         (r) => {
      try { return JSON.parse(r.body).final_price > 0 } catch { return false }
    },
    'estimate: latency < 500 ms':        (r) => r.timings.duration < 500,
  })

  estimateErrors.add(!ok)
  sleep(0.5 + Math.random())
}

// ── VU function: WebSocket tracking ──────────────────────────────────────────

function sioHandshake() {
  const pollUrl = TRACKING_URL.replace('ws://', 'http://').replace('/tracking', '') +
    '/socket.io/?EIO=4&transport=polling'

  const res = http.get(pollUrl, { headers: authHeaders() })
  if (res.status !== 200) return null

  try {
    return JSON.parse(res.body.replace(/^\d+/, '')).sid
  } catch {
    return null
  }
}

export function runTracking() {
  const connectStart = Date.now()

  const sid = sioHandshake()
  if (!sid) { wsErrors.add(1); sleep(1); return }

  const url = `${TRACKING_URL}?EIO=4&transport=websocket&sid=${sid}`

  const res = ws.connect(url, { headers: authHeaders() }, (socket) => {
    wsConnectDuration.add(Date.now() - connectStart)

    socket.on('open', () => {
      socket.send('2probe')
      socket.send('5')
      socket.send('40')
    })

    socket.on('message', (raw) => {
      if (raw === '2') { socket.send('3'); return }

      // Count received Socket.io events
      if (/^42/.test(raw)) wsMessages.add(1)

      // Subscribe to a synthetic order room
      if (raw === '40') {
        socket.send(`42["subscribe",{"orderId":"load-test-order-${__VU}"}]`)
      }
    })

    socket.on('error', () => wsErrors.add(1))

    // Hold for 90 s then gracefully disconnect
    socket.setTimeout(() => {
      socket.send('41')
      socket.close()
    }, 90_000)
  })

  const ok = check(res, { 'ws: upgrade 101': (r) => r && r.status === 101 })
  wsErrors.add(!ok)

  sleep(1)
}

// ── Summary / HTML report ─────────────────────────────────────────────────────

export function handleSummary(data) {
  const httpP95 = data.metrics.estimate_duration?.values?.['p(95)']?.toFixed(1) ?? 'N/A'
  const wsP95   = data.metrics.ws_connect_duration?.values?.['p(95)']?.toFixed(1) ?? 'N/A'
  const errRate = ((data.metrics.http_req_failed?.values?.rate ?? 0) * 100).toFixed(2)
  const passed  = Object.values(data.metrics)
    .every((m) => !m.thresholds || Object.values(m.thresholds).every((t) => t.ok))

  return {
    'results/combined-report.html': htmlReport(data, {
      title:    'Yobbul Combined Load Test',
      subtitle: `Estimate HTTP (100 VUs) + Tracking WebSocket (50 VUs)`,
    }),
    'results/combined-summary.txt': textSummary(data, { indent: ' ', enableColors: false }),

    stdout: [
      '',
      '╔═══════════════════════════════════════════════════════╗',
      '║          YOBBUL COMBINED LOAD TEST REPORT             ║',
      '╠═══════════════════════════════════════════════════════╣',
      `║  Result:       ${passed ? '✓  ALL THRESHOLDS PASSED     ' : '✗  THRESHOLD FAILURE         '}║`,
      `║  HTTP P95:     ${String(httpP95 + ' ms').padEnd(38)}║`,
      `║  WS P95:       ${String(wsP95 + ' ms').padEnd(38)}║`,
      `║  Error rate:   ${String(errRate + ' %').padEnd(38)}║`,
      `║  HTTP reqs:    ${String(data.metrics.http_reqs?.values?.count ?? 0).padEnd(38)}║`,
      `║  WS messages:  ${String(data.metrics.ws_messages_received?.values?.count ?? 0).padEnd(38)}║`,
      '╚═══════════════════════════════════════════════════════╝',
      '  Report: results/combined-report.html',
      '',
    ].join('\n'),
  }
}
