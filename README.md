# Mock Communications Service

A simulated async calling platform with REST + WebSocket APIs.

## Quick Start

```bash
docker compose up --build
```

Service starts at `http://localhost:3000`

**Default API Key:** `test-api-key-1234`

---

## API Reference

### POST /calls — Initiate a call

```bash
curl -X POST http://localhost:3000/calls \
  -H "Authorization: Bearer test-api-key-1234" \
  -H "Content-Type: application/json" \
  -d '{"from": "+1234567890", "to": "+0987654321", "metadata": {"campaign": "promo-q1"}}'
```

Response:
```json
{
  "call_id": "550e8400-e29b-41d4-a716-446655440000",
  "status": "QUEUED",
  "from": "+1234567890",
  "to": "+0987654321",
  "ws_url": "ws://localhost:3000/calls/550e8400.../ws",
  "created_at": "2024-01-15T10:30:00.000Z"
}
```

### GET /calls/:id — Fetch call state

```bash
curl http://localhost:3000/calls/550e8400-e29b-41d4-a716-446655440000 \
  -H "Authorization: Bearer test-api-key-1234"
```

Response:
```json
{
  "call_id": "550e8400-...",
  "from": "+1234567890",
  "to": "+0987654321",
  "status": "COMPLETED",
  "outcome": "answered",
  "recording": { "status": "completed", "url": "https://recordings.mock/..." },
  "events": [
    { "from": null, "to": "QUEUED", "at": "..." },
    { "from": "QUEUED", "to": "RINGING", "at": "..." },
    { "from": "RINGING", "to": "ANSWERED", "at": "..." },
    { "from": "ANSWERED", "to": "COMPLETED", "at": "..." }
  ]
}
```

### GET /metrics

```bash
curl http://localhost:3000/metrics \
  -H "Authorization: Bearer test-api-key-1234"
```

Response:
```json
{
  "total_calls": 42,
  "active_calls": 3,
  "calls_per_second": 1.2,
  "calls_by_status": { "QUEUED": 1, "RINGING": 1, "ANSWERED": 1, "COMPLETED": 39 },
  "recordings": { "pending": 0, "uploading": 1, "completed": 38, "failed": 1 }
}
```

---

## WebSocket — Real-time Updates

Connect with any WS client, passing your API key as a query param:

```bash
# Using wscat
npx wscat -c "ws://localhost:3000/calls/CALL_ID/ws?token=test-api-key-1234"
```

Messages you'll receive:
```json
// On connect
{ "event": "connected", "call_id": "...", "current_status": "QUEUED" }

// State transitions
{ "event": "state_change", "call_id": "...", "to": "RINGING", "timestamp": "..." }
{ "event": "state_change", "call_id": "...", "to": "ANSWERED", "outcome": "answered", "timestamp": "..." }
{ "event": "state_change", "call_id": "...", "to": "COMPLETED", "outcome": "answered", "timestamp": "..." }

// Recording lifecycle
{ "event": "recording_upload_started", "call_id": "..." }
{ "event": "recording_upload_complete", "status": "completed", "file_url": "https://..." }
```

---

## Call State Flow

```
QUEUED → RINGING → ANSWERED   → COMPLETED  (60% of calls)
QUEUED → RINGING → UNANSWERED → COMPLETED  (40% of calls)
```

Timing:
- `QUEUED → RINGING`: 0.5–2 seconds
- `RINGING → ANSWERED/UNANSWERED`: 3–8 seconds  
- `ANSWERED → COMPLETED`: 5–30 seconds
- `UNANSWERED → COMPLETED`: 1–5 seconds
- Recording upload: 2–10 seconds after COMPLETED

---

## Rate Limits

Default limits for `test-api-key-1234`:
- **Concurrent calls**: 10 active calls max
- **CPS**: 5 calls per second max

Exceeding limits returns `429 Too Many Requests`.

---

## Add a New API Key (via psql)

```sql
INSERT INTO api_keys (key, name, concurrent_limit, cps_limit)
VALUES ('my-new-key', 'Production Key', 50, 20);
```

---

## Health Check

```bash
curl http://localhost:3000/health
```
