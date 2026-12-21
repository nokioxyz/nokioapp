// SQLite persistence (built into Node). One file, so the host needs a persistent disk.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const file = process.env.NOKIO_DB || 'data/nokio.db';
if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
export const db = new DatabaseSync(file);
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS nonces (nonce TEXT PRIMARY KEY, address TEXT NOT NULL, message TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS api_keys (id TEXT PRIMARY KEY, owner TEXT NOT NULL, agent_id TEXT NOT NULL, name TEXT NOT NULL, prefix TEXT NOT NULL, digest TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL, per_job REAL NOT NULL, daily REAL NOT NULL, created_at INTEGER NOT NULL, last_used INTEGER, revoked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, owner TEXT NOT NULL, key_id TEXT, kind TEXT NOT NULL, status TEXT NOT NULL, tier TEXT NOT NULL, cost REAL NOT NULL,
  input TEXT NOT NULL, input_hash TEXT NOT NULL, idem TEXT, result TEXT, error TEXT, quote_id TEXT, created_at INTEGER NOT NULL, duration_ms INTEGER);
CREATE INDEX IF NOT EXISTS jobs_owner ON jobs (owner, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS jobs_idem ON jobs (owner, idem) WHERE idem IS NOT NULL;
CREATE TABLE IF NOT EXISTS strategies (id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS strategy_versions (strategy_id TEXT NOT NULL, version INTEGER NOT NULL, hash TEXT NOT NULL, definition TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (strategy_id, version));
CREATE TABLE IF NOT EXISTS quotes (id TEXT PRIMARY KEY, owner TEXT NOT NULL, workload_hash TEXT NOT NULL, tier TEXT NOT NULL, amount REAL NOT NULL, expires INTEGER NOT NULL, tx_hash TEXT UNIQUE, paid_at INTEGER, job_id TEXT);
CREATE TABLE IF NOT EXISTS submissions (id INTEGER PRIMARY KEY, type TEXT NOT NULL, owner TEXT, body TEXT NOT NULL, created_at INTEGER NOT NULL);
`);
// Workers die with the process, so unfinished jobs from an earlier run can never complete.
db.exec(`UPDATE quotes SET job_id = NULL WHERE job_id IN (SELECT id FROM jobs WHERE status IN ('QUEUED','RUNNING'));
UPDATE jobs SET status = 'FAILED', error = 'Interrupted by a server restart.' WHERE status IN ('QUEUED','RUNNING');`);

type V = string | number | null;
export const one = (sql: string, ...a: V[]) => db.prepare(sql).get(...a) as any;
export const all = (sql: string, ...a: V[]) => db.prepare(sql).all(...a) as any[];
export const run = (sql: string, ...a: V[]) => db.prepare(sql).run(...a);
