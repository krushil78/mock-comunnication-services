// auth.js — API key validation + rate limiting middleware
const { pool } = require('./db');

// In-memory CPS tracking: api_key_id -> { count, windowStart }
const cpsCounters = new Map();

// In-memory API key cache: key string -> api_key row (refresh every 30s)
const keyCache = new Map();
let cacheRefreshedAt = 0;

async function getApiKey(keyString) {
  const now = Date.now();
  if (now - cacheRefreshedAt > 30000) {
    keyCache.clear();
    cacheRefreshedAt = now;
  }

  if (keyCache.has(keyString)) return keyCache.get(keyString);

  const { rows } = await pool.query(
    `SELECT * FROM api_keys WHERE key=$1`,
    [keyString]
  );
  const row = rows[0] || null;
  keyCache.set(keyString, row);
  return row;
}

function checkCPS(apiKeyId, limit) {
  const now = Date.now();
  let counter = cpsCounters.get(apiKeyId);

  if (!counter || now - counter.windowStart >= 1000) {
    // New window
    counter = { count: 1, windowStart: now };
    cpsCounters.set(apiKeyId, counter);
    return true;
  }

  if (counter.count >= limit) return false;
  counter.count++;
  return true;
}

async function checkConcurrent(apiKeyId, limit) {
  const { rows } = await pool.query(
    `SELECT COUNT(*) as cnt FROM calls 
     WHERE api_key_id=$1 AND status NOT IN ('COMPLETED','FAILED','UNANSWERED')`,
    [apiKeyId]
  );
  // UNANSWERED is still "active" so let's include it too
  const { rows: rows2 } = await pool.query(
    `SELECT COUNT(*) as cnt FROM calls 
     WHERE api_key_id=$1 AND status IN ('QUEUED','RINGING','ANSWERED','UNANSWERED')`,
    [apiKeyId]
  );
  return parseInt(rows2[0].cnt) < limit;
}

// Middleware: attach apiKey to req, enforce limits only on POST /calls
async function requireApiKey(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing Authorization header (Bearer token required)' });
  }

  const keyString = authHeader.slice(7).trim();
  const apiKey = await getApiKey(keyString);

  if (!apiKey) {
    return res.status(401).json({ error: 'Invalid API key' });
  }

  req.apiKey = apiKey;
  next();
}

// Middleware: enforce CPS + concurrent limits (use only on POST /calls)
async function enforceRateLimits(req, res, next) {
  const { id, cps_limit, concurrent_limit } = req.apiKey;

  // CPS check
  if (!checkCPS(id, cps_limit)) {
    return res.status(429).json({
      error: `CPS limit exceeded (max ${cps_limit} calls/second)`,
      retry_after_ms: 1000,
    });
  }

  // Concurrent check
  const withinConcurrent = await checkConcurrent(id, concurrent_limit);
  if (!withinConcurrent) {
    return res.status(429).json({
      error: `Concurrent call limit exceeded (max ${concurrent_limit} active calls)`,
    });
  }

  next();
}

module.exports = { requireApiKey, enforceRateLimits };
