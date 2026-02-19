// callEngine.js — drives call state transitions automatically
const { pool } = require('./db');
const { broadcast } = require('./wsManager');
const { scheduleRecordingUpload } = require('./recording');

const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

async function transitionCall(callId, toState, extra = {}) {
  const { rows } = await pool.query(
    `UPDATE calls 
     SET status=$1, updated_at=NOW(), outcome=COALESCE($2, outcome),
         completed_at=CASE WHEN $1='COMPLETED' THEN NOW() ELSE completed_at END
     WHERE id=$3
     RETURNING status, outcome`,
    [toState, extra.outcome || null, callId]
  );

  if (!rows.length) return;

  // Log the event
  await pool.query(
    `INSERT INTO call_events (call_id, from_state, to_state)
     SELECT $1, 
       (SELECT to_state FROM call_events WHERE call_id=$1 ORDER BY occurred_at DESC LIMIT 1),
       $2`,
    [callId, toState]
  );

  // Broadcast to WebSocket subscribers
  broadcast(callId, {
    event: 'state_change',
    to: toState,
    outcome: rows[0].outcome,
  });

  console.log(`📞 Call [${callId.slice(0, 8)}…] → ${toState}${extra.outcome ? ` (${extra.outcome})` : ''}`);
}

async function runCallLifecycle(callId) {
  // Determine call outcome upfront: 60% answered, 40% unanswered
  const willBeAnswered = Math.random() < 0.6;

  try {
    // QUEUED → RINGING (0.5–2s)
    await sleep(rand(500, 2000));
    await transitionCall(callId, 'RINGING');

    // RINGING → ANSWERED or UNANSWERED (3–8s)
    await sleep(rand(3000, 8000));

    if (willBeAnswered) {
      await transitionCall(callId, 'ANSWERED', { outcome: 'answered' });

      // ANSWERED → COMPLETED (5–30s)
      await sleep(rand(5000, 30000));
      await transitionCall(callId, 'COMPLETED', { outcome: 'answered' });
    } else {
      await transitionCall(callId, 'UNANSWERED', { outcome: 'unanswered' });

      // UNANSWERED → COMPLETED (1–5s)
      await sleep(rand(1000, 5000));
      await transitionCall(callId, 'COMPLETED', { outcome: 'unanswered' });
    }

    // Kick off background recording upload
    await scheduleRecordingUpload(callId);
  } catch (err) {
    console.error(`Call engine error for ${callId}:`, err.message);

    // Try to mark call as failed
    try {
      await pool.query(
        `UPDATE calls SET status='FAILED', updated_at=NOW() WHERE id=$1`,
        [callId]
      );
      broadcast(callId, { event: 'state_change', to: 'FAILED' });
    } catch (_) {}
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = { runCallLifecycle };
