#!/usr/bin/env node
/**
 * Mock Communications Service — Full API Test Suite
 * Run: node test-api.js
 * Make sure the service is running: docker compose up --build
 */

const BASE_URL = 'http://localhost:3000';
const VALID_KEY = 'test-api-key-1234';
const INVALID_KEY = 'fake-key-xyz';

let passed = 0;
let failed = 0;
let createdCallId = null;

// ─── Helpers ────────────────────────────────────────────────────────────────

function log(msg) { console.log(msg); }
function ok(label) { passed++; console.log(`  ✅ PASS: ${label}`); }
function fail(label, reason) { failed++; console.log(`  ❌ FAIL: ${label} — ${reason}`); }
function section(title) { console.log(`\n${'─'.repeat(55)}\n📋 ${title}\n${'─'.repeat(55)}`); }

async function req(method, path, { body, token = VALID_KEY } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  let data;
  try { data = await res.json(); } catch { data = null; }

  return { status: res.status, data };
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ─── Tests ──────────────────────────────────────────────────────────────────

async function testHealth() {
  section('1. Health Check');
  const { status, data } = await req('GET', '/health', { token: null });
  status === 200 && data?.status === 'ok'
    ? ok('GET /health returns 200 with status:ok')
    : fail('GET /health', `got ${status} ${JSON.stringify(data)}`);
}

async function testAuth() {
  section('2. Authentication');

  // No token
  const r1 = await req('POST', '/calls', { token: null, body: { from: '+1', to: '+2' } });
  r1.status === 401
    ? ok('No token → 401')
    : fail('No token should 401', `got ${r1.status}`);

  // Invalid token
  const r2 = await req('POST', '/calls', { token: INVALID_KEY, body: { from: '+1', to: '+2' } });
  r2.status === 401
    ? ok('Invalid token → 401')
    : fail('Invalid token should 401', `got ${r2.status}`);

  // Valid token
  const r3 = await req('GET', '/metrics');
  r3.status === 200
    ? ok('Valid token → 200')
    : fail('Valid token should 200', `got ${r3.status}`);
}

async function testPostCalls() {
  section('3. POST /calls — Initiate Call');

  // Missing fields
  const r1 = await req('POST', '/calls', { body: {} });
  r1.status === 400
    ? ok('Missing from/to → 400')
    : fail('Missing fields should 400', `got ${r1.status}`);

  // Missing "to"
  const r2 = await req('POST', '/calls', { body: { from: '+1234567890' } });
  r2.status === 400
    ? ok('Missing "to" → 400')
    : fail('Missing to should 400', `got ${r2.status}`);

  // Valid call
  const r3 = await req('POST', '/calls', {
    body: { from: '+1234567890', to: '+0987654321', metadata: { campaign: 'test-run' } }
  });

  if (r3.status === 201) {
    ok('Valid call → 201');

    const d = r3.data;
    createdCallId = d.call_id;

    d.call_id     ? ok('Response has call_id')   : fail('Missing call_id', JSON.stringify(d));
    d.status === 'QUEUED' ? ok('Initial status is QUEUED') : fail('Status should be QUEUED', d.status);
    d.ws_url      ? ok('Response has ws_url')    : fail('Missing ws_url', JSON.stringify(d));
    d.ws_url?.startsWith('ws://') ? ok('ws_url starts with ws://') : fail('ws_url format wrong', d.ws_url);
    d.created_at  ? ok('Response has created_at'): fail('Missing created_at', JSON.stringify(d));

    log(`\n     📞 Created call_id: ${createdCallId}`);
    log(`     🔌 WebSocket URL:   ${d.ws_url}`);
  } else {
    fail('Valid call should 201', `got ${r3.status} ${JSON.stringify(r3.data)}`);
  }
}

async function testGetCall() {
  section('4. GET /calls/:id — Fetch Call State');

  if (!createdCallId) {
    fail('GET /calls/:id', 'No call_id available (POST /calls failed)');
    return;
  }

  // Not found
  const r1 = await req('GET', '/calls/00000000-0000-0000-0000-000000000000');
  r1.status === 404
    ? ok('Unknown ID → 404')
    : fail('Unknown ID should 404', `got ${r1.status}`);

  // Valid
  const r2 = await req('GET', `/calls/${createdCallId}`);

  if (r2.status === 200) {
    ok('Valid call_id → 200');
    const d = r2.data;

    d.call_id  ? ok('Has call_id')   : fail('Missing call_id', JSON.stringify(d));
    d.from     ? ok('Has from')      : fail('Missing from', JSON.stringify(d));
    d.to       ? ok('Has to')        : fail('Missing to', JSON.stringify(d));
    d.status   ? ok('Has status')    : fail('Missing status', JSON.stringify(d));
    Array.isArray(d.events) ? ok('Has events array') : fail('Missing events', JSON.stringify(d));
    d.events.length > 0 ? ok('Events is non-empty') : fail('Events should have QUEUED entry', JSON.stringify(d.events));

    log(`\n     Current status: ${d.status}`);
  } else {
    fail('GET /calls/:id', `got ${r2.status} ${JSON.stringify(r2.data)}`);
  }
}

async function testMetrics() {
  section('5. GET /metrics');

  const { status, data } = await req('GET', '/metrics');

  if (status === 200) {
    ok('GET /metrics → 200');

    typeof data.total_calls === 'number'   ? ok('Has total_calls (number)')   : fail('Missing total_calls', JSON.stringify(data));
    typeof data.active_calls === 'number'  ? ok('Has active_calls (number)')  : fail('Missing active_calls', JSON.stringify(data));
    typeof data.calls_per_second === 'number' ? ok('Has calls_per_second')    : fail('Missing calls_per_second', JSON.stringify(data));
    data.calls_by_status                   ? ok('Has calls_by_status')        : fail('Missing calls_by_status', JSON.stringify(data));
    data.recordings                        ? ok('Has recordings object')      : fail('Missing recordings', JSON.stringify(data));
    typeof data.recordings.pending === 'number'   ? ok('recordings.pending is number')   : fail('Bad recordings.pending', JSON.stringify(data));
    typeof data.recordings.completed === 'number' ? ok('recordings.completed is number') : fail('Bad recordings.completed', JSON.stringify(data));

    log(`\n     Metrics snapshot:`);
    log(`       total_calls:       ${data.total_calls}`);
    log(`       active_calls:      ${data.active_calls}`);
    log(`       calls_per_second:  ${data.calls_per_second}`);
    log(`       calls_by_status:   ${JSON.stringify(data.calls_by_status)}`);
    log(`       recordings:        ${JSON.stringify(data.recordings)}`);
  } else {
    fail('GET /metrics', `got ${status} ${JSON.stringify(data)}`);
  }
}

async function testStateProgression() {
  section('6. Call State Machine Progression');

  if (!createdCallId) {
    fail('State progression', 'No call_id available');
    return;
  }

  const seenStates = new Set();
  const validStates = ['QUEUED', 'RINGING', 'ANSWERED', 'UNANSWERED', 'COMPLETED'];
  const maxWait = 60000; // 60s max
  const pollInterval = 1500;
  let elapsed = 0;
  let lastStatus = null;

  log(`  ⏳ Polling call state for up to 60s...`);

  while (elapsed < maxWait) {
    const { status, data } = await req('GET', `/calls/${createdCallId}`);
    if (status !== 200) break;

    const s = data.status;
    if (s !== lastStatus) {
      log(`     [${(elapsed / 1000).toFixed(1)}s] Status: ${s} ${data.outcome ? `(${data.outcome})` : ''}`);
      seenStates.add(s);
      lastStatus = s;
    }

    if (s === 'COMPLETED') break;
    await sleep(pollInterval);
    elapsed += pollInterval;
  }

  seenStates.has('QUEUED')   ? ok('Passed through QUEUED')   : fail('Never saw QUEUED', `saw: ${[...seenStates]}`);
  seenStates.has('RINGING')  ? ok('Passed through RINGING')  : fail('Never saw RINGING', `saw: ${[...seenStates]}`);

  const hadAnswered   = seenStates.has('ANSWERED');
  const hadUnanswered = seenStates.has('UNANSWERED');
  (hadAnswered || hadUnanswered)
    ? ok(`Passed through ${hadAnswered ? 'ANSWERED' : 'UNANSWERED'}`)
    : fail('Never saw ANSWERED or UNANSWERED', `saw: ${[...seenStates]}`);

  seenStates.has('COMPLETED') ? ok('Reached COMPLETED') : fail('Never reached COMPLETED (may need more time)', `saw: ${[...seenStates]}`);

  // Check final call has outcome + events
  const { data: final } = await req('GET', `/calls/${createdCallId}`);
  final.outcome ? ok(`Has outcome: "${final.outcome}"`) : fail('Missing outcome on completed call', JSON.stringify(final));
  final.completed_at ? ok('Has completed_at timestamp') : fail('Missing completed_at', JSON.stringify(final));
  final.events?.length >= 4 ? ok(`Event log has ${final.events.length} entries`) : fail('Event log too short', JSON.stringify(final.events));
}

async function testRecordingUpload() {
  section('7. Recording Upload (after COMPLETED)');

  if (!createdCallId) {
    fail('Recording check', 'No call_id available');
    return;
  }

  log('  ⏳ Waiting up to 15s for recording upload...');

  let recordingDone = false;
  for (let i = 0; i < 15; i++) {
    await sleep(1000);
    const { data } = await req('GET', `/calls/${createdCallId}`);
    if (data?.recording) {
      log(`     Recording status: ${data.recording.status}`);
      if (data.recording.status === 'completed' || data.recording.status === 'failed') {
        recordingDone = true;

        data.recording.status === 'completed'
          ? ok('Recording upload completed')
          : ok('Recording upload failed gracefully (expected ~5% of the time)');

        if (data.recording.url) ok(`Recording URL present: ${data.recording.url}`);
        break;
      }
    }
  }

  if (!recordingDone) fail('Recording did not complete in 15s', 'may need more time');
}

async function testRateLimits() {
  section('8. Rate Limiting — CPS (5 calls/second)');

  log('  ⏳ Firing 8 concurrent calls to trigger CPS limit...');

  const results = await Promise.all(
    Array.from({ length: 8 }, () =>
      req('POST', '/calls', { body: { from: '+1111111111', to: '+2222222222' } })
    )
  );

  const statuses = results.map(r => r.status);
  const twoHundreds = statuses.filter(s => s === 201).length;
  const tooMany = statuses.filter(s => s === 429).length;

  log(`     201 Created: ${twoHundreds}, 429 Too Many: ${tooMany}`);

  tooMany > 0
    ? ok(`CPS limit triggered — ${tooMany} request(s) got 429`)
    : fail('CPS limit not triggered — all 8 calls succeeded (expected some 429s)', statuses.join(', '));

  twoHundreds > 0
    ? ok(`${twoHundreds} calls within limit succeeded`)
    : fail('No calls succeeded — something else is wrong', statuses.join(', '));
}

async function testWebSocket() {
  section('9. WebSocket Connection');

  if (!createdCallId) {
    fail('WebSocket', 'No call_id available');
    return;
  }

  // We'll test WS using Node's built-in - just validate URL format and that
  // the service returns a proper ws_url
  const { data } = await req('POST', '/calls', {
    body: { from: '+5551234567', to: '+5557654321' }
  });

  if (data?.ws_url) {
    ok(`ws_url returned: ${data.ws_url}`);
    data.ws_url.includes(data.call_id)
      ? ok('ws_url contains call_id')
      : fail('ws_url missing call_id', data.ws_url);
    log(`\n  💡 To test WS manually:`);
    log(`     npx wscat -c "${data.ws_url}?token=${VALID_KEY}"`);
  } else {
    fail('No ws_url in response', JSON.stringify(data));
  }
}

async function testNotFound() {
  section('10. Edge Cases');

  const r1 = await req('GET', '/nonexistent-route');
  r1.status === 404 ? ok('Unknown route → 404') : fail('Unknown route should 404', `got ${r1.status}`);

  const r2 = await req('GET', '/calls/not-a-uuid');
  (r2.status === 404 || r2.status === 400 || r2.status === 500)
    ? ok(`Invalid UUID → ${r2.status} (handled)`)
    : fail('Invalid UUID should error gracefully', `got ${r2.status}`);
}

// ─── Run All ─────────────────────────────────────────────────────────────────

async function runAll() {
  console.log(`
╔══════════════════════════════════════════════════════╗
║     Mock Communications Service — API Test Suite     ║
║     Target: ${BASE_URL.padEnd(41)}║
╚══════════════════════════════════════════════════════╝
  `);

  try {
    await testHealth();
    await testAuth();
    await testPostCalls();
    await testGetCall();
    await testMetrics();
    await testStateProgression();   // ~30-40s
    await testRecordingUpload();    // ~5-15s
    await testRateLimits();
    await testWebSocket();
    await testNotFound();
  } catch (err) {
    console.error('\n💥 Test runner crashed:', err.message);
  }

  const total = passed + failed;
  console.log(`
╔══════════════════════════════════════════════════════╗
║                   RESULTS SUMMARY                    ║
╠══════════════════════════════════════════════════════╣
║  Total:  ${String(total).padEnd(43)}║
║  Passed: ${String(passed).padEnd(43)}║
║  Failed: ${String(failed).padEnd(43)}║
╚══════════════════════════════════════════════════════╝
  `);

  process.exit(failed > 0 ? 1 : 0);
}

runAll();
