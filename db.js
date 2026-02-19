const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'postgres',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || '1234',
});

async function migrate() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS api_keys (
        id          SERIAL PRIMARY KEY,
        key         TEXT UNIQUE NOT NULL,
        name        TEXT NOT NULL DEFAULT 'default',
        concurrent_limit INT NOT NULL DEFAULT 10,
        cps_limit   INT NOT NULL DEFAULT 5,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      -- Seed a default API key if none exist
      INSERT INTO api_keys (key, name, concurrent_limit, cps_limit)
      VALUES ('test-api-key-1234', 'Test Key', 10, 5)
      ON CONFLICT (key) DO NOTHING;

      CREATE TABLE IF NOT EXISTS calls (
        id           UUID PRIMARY KEY,
        api_key_id   INT NOT NULL REFERENCES api_keys(id),
        from_number  TEXT NOT NULL,
        to_number    TEXT NOT NULL,
        status       TEXT NOT NULL DEFAULT 'QUEUED',
        outcome      TEXT,
        metadata     JSONB,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        completed_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS call_events (
        id          SERIAL PRIMARY KEY,
        call_id     UUID NOT NULL REFERENCES calls(id),
        from_state  TEXT,
        to_state    TEXT NOT NULL,
        occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS recordings (
        id           SERIAL PRIMARY KEY,
        call_id      UUID NOT NULL REFERENCES calls(id),
        status       TEXT NOT NULL DEFAULT 'pending',
        file_url     TEXT,
        started_at   TIMESTAMPTZ,
        completed_at TIMESTAMPTZ,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    console.log('✅ Database migrations complete');
  } finally {
    client.release();
  }
}

module.exports = { pool, migrate };
