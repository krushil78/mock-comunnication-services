// calls.js — REST routes for call management
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { pool } = require('./db');
const { requireApiKey, enforceRateLimits } = require('./auth');
const { runCallLifecycle } = require('./callEngine');

const router = express.Router();

// POST /calls — initiate a new call
router.post('/', requireApiKey, enforceRateLimits, async (req, res) => {
  const { from, to, metadata } = req.body;

  if (!from || !to) {
    return res.status(400).json({ error: '`from` and `to` are required' });
  }

  const callId = uuidv4();
  const host = req.headers['x-forwarded-host'] || req.headers['host'] || 'localhost:3000';
  const protocol = req.headers['x-forwarded-proto'] === 'https' ? 'wss' : 'ws';

  // Insert call into DB
  await pool.query(
    `INSERT INTO calls (id, api_key_id, from_number, to_number, status, metadata)
     VALUES ($1, $2, $3, $4, 'QUEUED', $5)`,
    [callId, req.apiKey.id, from, to, JSON.stringify(metadata || {})]
  );

  // Log initial event
  await pool.query(
    `INSERT INTO call_events (call_id, from_state, to_state) VALUES ($1, NULL, 'QUEUED')`,
    [callId]
  );

  // Fire and forget: run the call lifecycle in background
  runCallLifecycle(callId).catch((err) =>
    console.error('Unhandled call engine error:', err)
  );

  res.status(201).json({
    call_id: callId,
    status: 'QUEUED',
    from,
    to,
    ws_url: `${protocol}://${host}/calls/${callId}/ws`,
    created_at: new Date().toISOString(),
  });
});

// GET /calls/:id — fetch current call state
router.get('/:id', requireApiKey, async (req, res) => {
  const { id } = req.params;

  const { rows } = await pool.query(
    `SELECT c.id, c.from_number, c.to_number, c.status, c.outcome, 
            c.metadata, c.created_at, c.updated_at, c.completed_at,
            r.status as recording_status, r.file_url as recording_url
     FROM calls c
     LEFT JOIN recordings r ON r.call_id = c.id
     WHERE c.id = $1 AND c.api_key_id = $2`,
    [id, req.apiKey.id]
  );

  if (!rows.length) {
    return res.status(404).json({ error: 'Call not found' });
  }

  const call = rows[0];

  // Fetch event history
  const { rows: events } = await pool.query(
    `SELECT from_state, to_state, occurred_at FROM call_events
     WHERE call_id=$1 ORDER BY occurred_at ASC`,
    [id]
  );

  res.json({
    call_id: call.id,
    from: call.from_number,
    to: call.to_number,
    status: call.status,
    outcome: call.outcome,
    metadata: call.metadata,
    recording: call.recording_status
      ? { status: call.recording_status, url: call.recording_url }
      : null,
    events: events.map((e) => ({
      from: e.from_state,
      to: e.to_state,
      at: e.occurred_at,
    })),
    created_at: call.created_at,
    updated_at: call.updated_at,
    completed_at: call.completed_at,
  });
});

module.exports = router;
