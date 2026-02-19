// metrics.js — GET /metrics
const express = require('express');
const { pool } = require('./db');
const { requireApiKey } = require('./auth');

const router = express.Router();

// Rolling CPS: count calls initiated in the last second
async function computeCPS() {
  const { rows } = await pool.query(
    `SELECT COUNT(*) as cnt FROM calls 
     WHERE created_at >= NOW() - INTERVAL '1 second'`
  );
  return parseFloat(rows[0].cnt);
}

router.get('/', requireApiKey, async (req, res) => {
  const [statusCounts, recordingCounts, cps] = await Promise.all([
    pool.query(
      `SELECT status, COUNT(*) as cnt FROM calls GROUP BY status`
    ),
    pool.query(
      `SELECT status, COUNT(*) as cnt FROM recordings GROUP BY status`
    ),
    computeCPS(),
  ]);

  const byStatus = {};
  for (const row of statusCounts.rows) byStatus[row.status] = parseInt(row.cnt);

  const byRecording = {};
  for (const row of recordingCounts.rows) byRecording[row.status] = parseInt(row.cnt);

  const activeCalls =
    (byStatus['QUEUED'] || 0) +
    (byStatus['RINGING'] || 0) +
    (byStatus['ANSWERED'] || 0) +
    (byStatus['UNANSWERED'] || 0);

  const totalCalls = Object.values(byStatus).reduce((a, b) => a + b, 0);

  res.json({
    total_calls: totalCalls,
    active_calls: activeCalls,
    calls_per_second: cps,
    calls_by_status: byStatus,
    recordings: {
      pending: byRecording['pending'] || 0,
      uploading: byRecording['uploading'] || 0,
      completed: byRecording['completed'] || 0,
      failed: byRecording['failed'] || 0,
    },
    generated_at: new Date().toISOString(),
  });
});

module.exports = router;
