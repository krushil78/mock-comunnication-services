// wsManager.js — manages WebSocket connections per call_id
// Maps call_id -> Set of WebSocket clients

const subscribers = new Map(); // call_id -> Set<ws>

function subscribe(callId, ws) {
  if (!subscribers.has(callId)) {
    subscribers.set(callId, new Set());
  }
  subscribers.get(callId).add(ws);

  ws.on('close', () => unsubscribe(callId, ws));
  ws.on('error', () => unsubscribe(callId, ws));
}

function unsubscribe(callId, ws) {
  const subs = subscribers.get(callId);
  if (subs) {
    subs.delete(ws);
    if (subs.size === 0) subscribers.delete(callId);
  }
}

function broadcast(callId, event) {
  const subs = subscribers.get(callId);
  if (!subs || subs.size === 0) return;

  const payload = JSON.stringify({ ...event, call_id: callId, timestamp: new Date().toISOString() });

  for (const ws of subs) {
    if (ws.readyState === 1 /* OPEN */) {
      ws.send(payload);
    }
  }
}

function getSubscriberCount(callId) {
  return subscribers.get(callId)?.size || 0;
}

module.exports = { subscribe, broadcast, getSubscriberCount };
