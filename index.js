// index.js — entry point
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');
const { migrate } = require('./db');
const { requireApiKey } = require('./auth');
const callsRouter = require('./calls');
const metricsRouter = require('./metrics');
const { subscribe } = require('./wsManager');

const PORT = process.env.PORT || 3000;

async function main() {
  // Run DB migrations first
  await migrate();

  const app = express();
  app.use(express.json());

  // Health check (no auth)
  app.get('/health', (req, res) => res.json({ status: 'ok', ts: new Date() }));

  // REST routes
  app.use('/calls', callsRouter);
  app.use('/metrics', metricsRouter);

  // 404 handler
  app.use((req, res) => res.status(404).json({ error: 'Not found' }));

  // Error handler
  app.use((err, req, res, next) => {
    console.error('Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  // Create HTTP server (shared with WebSocket)
  const server = http.createServer(app);

  // WebSocket server — upgrade requests to /calls/:id/ws
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', async (request, socket, head) => {
    // Parse URL: /calls/:id/ws
    const match = request.url.match(/^\/calls\/([^/]+)\/ws$/);
    if (!match) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    const callId = match[1];

    // Auth: check Authorization header or query param ?token=
    const url = new URL(request.url, `http://${request.headers.host}`);
    const token =
      (request.headers['authorization'] || '').replace('Bearer ', '').trim() ||
      url.searchParams.get('token') ||
      '';

    // Validate key via DB
    const { pool } = require('./db');
    const { rows } = await pool.query(`SELECT id FROM api_keys WHERE key=$1`, [token]);
    if (!rows.length) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    // Check call exists
    const { rows: callRows } = await pool.query(
      `SELECT id, status FROM calls WHERE id=$1`, [callId]
    );
    if (!callRows.length) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      // Subscribe this client to call updates
      subscribe(callId, ws);

      // Send current state immediately on connect
      ws.send(JSON.stringify({
        event: 'connected',
        call_id: callId,
        current_status: callRows[0].status,
        timestamp: new Date().toISOString(),
        message: 'Subscribed to call updates. State changes will be streamed here.',
      }));

      console.log(`🔌 WS client connected for call [${callId.slice(0, 8)}…]`);
    });
  });

  server.listen(PORT, () => {
    console.log(`
🚀 Mock Communications Service running!
   REST:      http://localhost:${PORT}
   Health:    http://localhost:${PORT}/health
   WebSocket: ws://localhost:${PORT}/calls/:id/ws?token=<api-key>

📋 Default API Key: test-api-key-1234
    `);
  });
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
