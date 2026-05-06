/**
 * Load scenario: WebSocket connections to /tracking (Socket.io over ws://)
 * Target: 50 concurrent persistent WebSocket connections
 * SLA: P95 message latency < 500 ms, error rate < 1 %
 *
 * Run:
 *   k6 run load-tests/tracking-ws.js
 *
 * Note: k6 uses the native WebSocket API (not Socket.io client). We perform
 * the Socket.io handshake manually (HTTP polling upgrade → ws).
 */

import ws         from 'k6/ws'
import http       from 'k6/http'
import { check, sleep } from 'k6'
import { Trend, Rate, Counter } from 'k6/metrics'
import { htmlReport }  from 'https://raw.githubusercontent.com/benc-uk/k6-reporter/main/dist/bundle.js'
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.0.1/index.js'
import {
  BASE_URL, TRACKING_URL, AUTH_URL, THRESHOLDS, LOAD_TEST_TOKEN, customSummary,
} from './config.js'

// ── Custom metrics ────────────────────────────────────────────────────────────

const wsConnectDuration  = new Trend('ws_connect_duration', true)
const wsMessageLatency   = new Trend('ws_message_latency',  true)
const wsErrors           = new Rate('ws_errors')
const wsMessagesReceived = new Counter('ws_messages_received')

// ── Scenario ──────────────────────────────────────────────────────────────────

export const options = {
  scenarios: {
    tracking_ws: {
      executor:  'ramping-vus',
      startVUs:  0,
      stages: [
        { duration: '20s', target: 25 },   // ramp up
        { duration: '90s', target: 50 },   // full load
        { duration: '20s', target: 0  },   // ramp down
      ],
      gracefulRampDown: '10s',
    },
  },

  thresholds: {
    ...THRESHOLDS,
    ws_connect_duration:  ['p(95)<500'],
    ws_message_latency:   ['p(95)<500'],
    ws_errors:            ['rate<0.01'],
  },
}

// ── Socket.io handshake helpers ───────────────────────────────────────────────

function sioHandshake(trackingUrl) {
  // Socket.io v4 polling handshake to get a session ID
  const pollUrl = trackingUrl.replace('ws://', 'http://').replace('/tracking', '') +
    '/socket.io/?EIO=4&transport=polling'

  const res = http.get(pollUrl, {
    headers: {
      Authorization: `Bearer ${LOAD_TEST_TOKEN}`,
    },
  })

  if (res.status !== 200) return null

  try {
    // Response is: 0{"sid":"XXXX",...}
    const payload = JSON.parse(res.body.replace(/^\d+/, ''))
    return payload.sid
  } catch {
    return null
  }
}

function sioUpgradeUrl(trackingUrl, sid) {
  return `${trackingUrl}?EIO=4&transport=websocket&sid=${sid}`
}

// ── Socket.io framing ─────────────────────────────────────────────────────────
// Socket.io v4 frames: "42[event, data]" for message events

function parseSioEvent(raw) {
  // Strip the engine.io packet type prefix (e.g. "42")
  const match = raw.match(/^(\d+)(.*)$/)
  if (!match) return null
  const eioType = parseInt(match[1].slice(0, 1))
  const sioType = parseInt(match[1].slice(1) || '0')
  if (eioType === 4 && sioType === 2) {
    try { return JSON.parse(match[2]) } catch { return null }
  }
  return null
}

// ── Main VU logic ─────────────────────────────────────────────────────────────

export default function () {
  const connectStart = Date.now()

  // 1. Socket.io HTTP handshake
  const sid = sioHandshake(TRACKING_URL)
  if (!sid) {
    wsErrors.add(1)
    sleep(1)
    return
  }

  const url = sioUpgradeUrl(TRACKING_URL, sid)

  // 2. WebSocket upgrade
  const res = ws.connect(
    url,
    { headers: { Authorization: `Bearer ${LOAD_TEST_TOKEN}` } },
    function (socket) {
      wsConnectDuration.add(Date.now() - connectStart)

      socket.on('open', () => {
        // Socket.io probe + upgrade frames
        socket.send('2probe')   // EIO ping probe
        socket.send('5')        // EIO upgrade
        // Socket.io CONNECT to /tracking namespace
        socket.send('40')
      })

      socket.on('message', (raw) => {
        const msgReceivedAt = Date.now()

        // Respond to EIO pings
        if (raw === '2') { socket.send('3'); return }

        const event = parseSioEvent(raw)
        if (!event) return

        wsMessagesReceived.add(1)

        // Measure latency if the server includes a sentAt timestamp
        if (event[1]?.sentAt) {
          wsMessageLatency.add(msgReceivedAt - new Date(event[1].sentAt).getTime())
        }

        // Subscribe to order tracking once connected
        if (event[0] === 'connect') {
          // Join a synthetic order room for this VU
          const orderId = `load-test-order-${__VU}`
          socket.send(`42["subscribe",{"orderId":"${orderId}"}]`)
        }
      })

      socket.on('error', (e) => {
        wsErrors.add(1)
      })

      // Hold connection for 90 seconds to simulate a real tracking session
      socket.setTimeout(() => {
        socket.send('41')   // Socket.io disconnect
        socket.close()
      }, 90_000)
    },
  )

  const ok = check(res, {
    'WS connection established': (r) => r && r.status === 101,
  })

  wsErrors.add(!ok)

  sleep(1)
}

// ── Reports ───────────────────────────────────────────────────────────────────

export function handleSummary(data) {
  return {
    'results/tracking-ws-report.html': htmlReport(data, { title: 'Tracking WebSocket Load Test' }),
    'results/tracking-ws-summary.txt': textSummary(data, { indent: ' ', enableColors: false }),
    ...customSummary(data),
  }
}
