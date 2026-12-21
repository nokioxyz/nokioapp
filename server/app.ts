// REST v1 + MCP. Transport-free: index.ts turns HTTP into ApiRequest and back.
import { createHash, randomBytes } from 'node:crypto';
import { verifyMessage, isAddress, type Hex } from 'viem';
import { BRAND, CHAIN, HOLDER_TIERS, PAYMENTS, PRICING, TOKEN, USDG, tierForBalance, type ComputeTier } from '../src/config.ts';
import { INSTRUMENTS, getCandles, getQuotes, isCrypto } from '../src/lib/market.ts';
import { synthesize } from '../src/lib/synth.ts';
import { publicClient, readBalances, verifyUsdgPayment } from '../src/lib/chain.ts';
import { one, all, run } from './db.ts';
import { ApiError, bad, notFound } from './errors.ts';
import { execute, cancel, load } from './engine.ts';
import { int, num, obj, pick, str, strategy, symbol, tierOf, workload, type Kind, type Limits } from './validate.ts';
import { openapi } from './openapi.ts';
import { mcp } from './mcp.ts';
import { adminLogin, adminLogout, requireAdmin, saveSite, site } from './site.ts';

export type ApiRequest = { method: string; path: string; query: URLSearchParams; headers: Record<string, string | undefined>; body: unknown; ip: string };
export type ApiResponse = { status: number; body: unknown };
export const SCOPES = ['markets:read', 'research:run', 'jobs:read'] as const;
type Scope = typeof SCOPES[number];
export type Principal = { owner: string; key: null | { id: string; scopes: Scope[]; perJob: number; daily: number } };

const DAY = 864e5, SESSION_MS = 7 * DAY, NONCE_MS = 10 * 60e3, JOBS_KEPT = 500, MAX_ACTIVE = 5;
const HOSTS = (process.env.NOKIO_HOSTS || 'localhost:5173,127.0.0.1:5173,localhost:4173,localhost:8787,127.0.0.1:8787').split(',').map(s => s.trim());
const ADMINS = (process.env.NOKIO_ADMINS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const uid = (p: string) => `${p}_${randomBytes(8).toString('hex')}`;

/* ---------- rate limits (fixed one-minute windows) ---------- */
const hits = new Map<string, number>();
setInterval(() => hits.clear(), 60_000).unref();
function limit(key: string, max: number) {
  const n = (hits.get(key) ?? 0) + 1;
  hits.set(key, n);
  if (n > max) throw new ApiError(429, 'rate_limited', `Too many requests. The limit is ${max} per minute.`);
}

/* ---------- authentication ---------- */
const bearer = (h: ApiRequest['headers']) => h.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
function authenticate(h: ApiRequest['headers']): Principal | null {
  const token = h['x-api-key'] || bearer(h);
  if (!token) return null;
  if (token.startsWith('nk_live_')) {
    const k = one('SELECT * FROM api_keys WHERE digest = ? AND revoked = 0', sha(token));
    if (!k) throw new ApiError(401, 'invalid_key', 'This API key is unknown or revoked.');
    run('UPDATE api_keys SET last_used = ? WHERE id = ?', Date.now(), k.id);
    return { owner: k.owner, key: { id: k.id, scopes: JSON.parse(k.scopes), perJob: k.per_job, daily: k.daily } };
  }
  const s = one('SELECT owner FROM sessions WHERE digest = ? AND expires > ?', sha(token), Date.now());
  if (!s) throw new ApiError(401, 'invalid_session', 'The session has expired. Sign in again.');
  return { owner: s.owner, key: null };
}
export function need(p: Principal | null, scope: Scope): Principal {
  if (!p) throw new ApiError(401, 'unauthenticated', 'Send an X-API-Key header or a wallet session.');
  if (p.key && !p.key.scopes.includes(scope)) throw new ApiError(403, 'missing_scope', `This key lacks the "${scope}" scope.`);
  return p;
}
function session(p: Principal | null): Principal {
  if (!p) throw new ApiError(401, 'unauthenticated', 'Sign in with your wallet.');
  if (p.key) throw new ApiError(403, 'session_required', 'API keys cannot manage the account. Sign in with the wallet.');
  return p;
}

/* ---------- jobs ---------- */
async function terms(owner: string, tier: ComputeTier) {
  let holder = HOLDER_TIERS[0];
  if (TOKEN.ca) holder = tierForBalance((await readBalances(owner as Hex, CHAIN.id)).token ?? 0);
  const lim: Limits = { maxBars: Math.max(tier.maxBars, holder.maxBars), maxEvals: Math.max(tier.maxEvals, holder.maxEvals), maxPaths: Math.max(tier.maxPaths, holder.maxPaths) };
  return { lim, cost: PAYMENTS.enabled ? +(tier.price * (1 - holder.discount / 100)).toFixed(2) : 0 };
}
function checkBudget(p: Principal, cost: number) {
  if (!p.key) return;
  if (cost > p.key.perJob) throw new ApiError(403, 'per_job_limit', `This job costs ${cost} USDG. The key allows ${p.key.perJob} USDG per job.`);
  const spent = one("SELECT COALESCE(SUM(cost), 0) AS s FROM jobs WHERE key_id = ? AND created_at > ? AND status != 'FAILED'", p.key.id, Date.now() - DAY).s;
  if (spent + cost > p.key.daily) throw new ApiError(403, 'daily_limit', `This job would pass the key's daily budget of ${p.key.daily} USDG (${spent.toFixed(2)} used).`);
}

async function materialize(kind: Kind, w: any) {
  const candles = async (s: string, tf: '1d' | '4h' | '1h', n: number) => {
    try { return await getCandles(s, tf, n); } catch { throw new ApiError(502, 'feed_unavailable', `The market feed for ${s} is unreachable.`); }
  };
  if (kind === 'backtest' || kind === 'optimize') {
    const d = await candles(w.strategy.symbol, w.strategy.timeframe, w.bars);
    if (d.candles.length < 60) throw new ApiError(422, 'not_enough_data', 'Not enough historical candles for this asset and timeframe.');
    return { payload: { ...w, candles: d.candles }, sources: { [w.strategy.symbol]: d.source } };
  }
  const n = kind === 'simulate' ? 365 : w.bars;
  const data = await Promise.all(w.assets.map((a: any) => candles(a.symbol, '1d', n)));
  const sources = Object.fromEntries(w.assets.map((a: any, i: number) => [a.symbol, data[i].source]));
  if (kind === 'simulate') return { payload: { ...w, assets: w.assets.map((a: any, i: number) => ({ ...a, closes: data[i].candles.map((c: any) => c.close) })) }, sources };
  const b = await candles(w.benchmark, '1d', n);
  return {
    payload: { assets: w.assets.map((a: any, i: number) => ({ ...a, candles: data[i].candles, crypto: isCrypto(a.symbol) })), benchmark: b.candles },
    sources: { ...sources, [w.benchmark]: b.source },
  };
}

const view = (j: any, withResult = false) => ({
  id: j.id, kind: j.kind, status: j.status, tier: j.tier, costUsdg: j.cost, inputHash: j.input_hash, input: JSON.parse(j.input), keyId: j.key_id,
  error: j.error, createdAt: j.created_at, durationMs: j.duration_ms, ...(withResult ? { result: j.result ? JSON.parse(j.result) : null } : {}),
});
const jobRow = (id: string, owner: string) => {
  const j = one('SELECT * FROM jobs WHERE id = ? AND owner = ?', id, owner);
  if (!j) throw notFound('Job not found.');
  return j;
};
const active = new Map<string, Promise<void>>();

async function submit(p: Principal, kind: Kind, raw: unknown, idemHeader?: string) {
  const body = obj(raw), tier = tierOf(body.tier);
  const { lim, cost } = await terms(p.owner, tier);
  const w = workload(kind, body, tier, lim), input = JSON.stringify(w), hash = sha(`${kind}:${input}`);
  const idem = idemHeader ? str(idemHeader, 'Idempotency-Key', 120) : null;
  // No await from here to the insert, so two identical requests cannot both pass the checks.
  if (idem) {
    const prev = one('SELECT id, input_hash FROM jobs WHERE owner = ? AND idem = ?', p.owner, idem);
    if (prev && prev.input_hash !== hash) throw new ApiError(409, 'idempotency_conflict', 'This Idempotency-Key was already used with a different workload.');
    if (prev) return { id: prev.id as string, replayed: true };
  }
  if (one("SELECT COUNT(*) AS n FROM jobs WHERE owner = ? AND status IN ('QUEUED','RUNNING')", p.owner).n >= MAX_ACTIVE) throw new ApiError(429, 'too_many_jobs', `At most ${MAX_ACTIVE} jobs can run at once per wallet.`);
  checkBudget(p, cost);
  const id = uid('job');
  let quoteId: string | null = null;
  if (cost > 0) {
    if (!body.quoteId) throw new ApiError(402, 'payment_required', `Tier "${tier.id}" costs ${cost} USDG. Create a quote with POST /api/v1/compute/quote, pay it, verify it, then send its quoteId.`);
    quoteId = str(body.quoteId, 'quoteId', 40);
    const used = run('UPDATE quotes SET job_id = ? WHERE id = ? AND owner = ? AND workload_hash = ? AND tier = ? AND paid_at IS NOT NULL AND job_id IS NULL', id, quoteId, p.owner, hash, tier.id);
    if (!used.changes) throw new ApiError(402, 'quote_invalid', 'The quote is unpaid, already used, or was made for a different workload.');
  }
  run('INSERT INTO jobs (id, owner, key_id, kind, status, tier, cost, input, input_hash, idem, quote_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    id, p.owner, p.key?.id ?? null, kind, 'QUEUED', tier.id, cost, input, hash, idem, quoteId, Date.now());
  // Keep the ledger bounded. Paid jobs are never pruned.
  run("DELETE FROM jobs WHERE owner = ? AND status NOT IN ('QUEUED','RUNNING') AND cost = 0 AND id NOT IN (SELECT id FROM jobs WHERE owner = ? ORDER BY created_at DESC LIMIT ?)", p.owner, p.owner, JOBS_KEPT);

  const work = async () => {
    let t0 = Date.now();
    try {
      const { payload, sources } = await materialize(kind, w);
      if (one('SELECT status FROM jobs WHERE id = ?', id).status !== 'QUEUED') return; // cancelled while loading data
      const result = await execute(id, kind, payload, () => { t0 = Date.now(); run("UPDATE jobs SET status = 'RUNNING' WHERE id = ?", id); });
      run("UPDATE jobs SET status = 'COMPLETED', result = ?, duration_ms = ? WHERE id = ?", JSON.stringify({ ...result, sources }), Date.now() - t0, id);
    } catch (e) {
      run("UPDATE jobs SET status = 'FAILED', error = ?, duration_ms = ? WHERE id = ? AND status != 'FAILED'", (e as Error).message, Date.now() - t0, id);
      if (quoteId) run('UPDATE quotes SET job_id = NULL WHERE id = ? AND job_id = ?', quoteId, id); // a paid job that failed can be retried
    }
  };
  active.set(id, work().finally(() => active.delete(id)));
  return { id, replayed: false };
}

export async function runSync(p: Principal, kind: Kind, body: unknown, idem?: string) {
  const { id } = await submit(p, kind, body, idem);
  await active.get(id);
  const j = jobRow(id, p.owner);
  if (j.status === 'FAILED') throw new ApiError(422, 'job_failed', j.error || 'The job failed.', { jobId: id });
  return view(j, true);
}

/* ---------- routes ---------- */
const feedDown = () => new ApiError(502, 'feed_unavailable', 'The market feed is unreachable.');
export const marketData = {
  async candles(s: unknown, tf: unknown, n: unknown) {
    const sym = symbol(s), timeframe = pick(tf, 'timeframe', ['1d', '4h', '1h'] as const, '1d'), lim = int(n === undefined ? undefined : Number(n), 'limit', 1, 1000, 100);
    const d = await getCandles(sym, timeframe, lim).catch(() => { throw feedDown(); });
    return { symbol: sym, timeframe, source: d.source, candles: d.candles };
  },
  async quotes(syms: string[]) {
    return getQuotes(syms.map(s => symbol(s))).catch(() => { throw feedDown(); });
  },
};
const SYNC: Record<string, Kind> = { backtests: 'backtest', optimizations: 'optimize', simulations: 'simulate', 'portfolio/analyze': 'portfolio' };
const KINDS = ['backtest', 'optimize', 'simulate', 'portfolio'] as const;
const keyView = (k: any) => ({ id: k.id, agentId: k.agent_id, name: k.name, prefix: k.prefix, scopes: JSON.parse(k.scopes), perJob: k.per_job, daily: k.daily, createdAt: k.created_at, lastUsed: k.last_used, revoked: !!k.revoked });
type Out = { data: unknown; status?: number; raw?: boolean };

async function route(r: ApiRequest): Promise<Out> {
  limit(`ip:${r.ip}`, 300);
  const path = r.path.replace(/^\/api\/v1\/?/, '').replace(/\/$/, '');
  let seg: string[];
  try { seg = path.split('/').map(decodeURIComponent); } catch { throw bad('Malformed URL.'); }
  const at = `${r.method} ${path}`;
  const p = authenticate(r.headers);
  if (p?.key) limit(`key:${p.key.id}`, 120);

  /* public */
  if (at === 'GET status') {
    const [feed, block] = await Promise.all([getQuotes(['BTC/USD']).then(() => true, () => false), publicClient(CHAIN.id).getBlockNumber().then(Number, () => null)]);
    return { data: { api: 'operational', engine: { status: 'operational', ...load() }, marketFeed: feed ? 'operational' : 'down', chain: { id: CHAIN.id, status: block ? 'operational' : 'down', block }, paymentsEnabled: PAYMENTS.enabled } };
  }
  if (at === 'GET pricing') return { data: { paymentsEnabled: PAYMENTS.enabled, currency: 'USDG', chainId: CHAIN.id, tiers: PRICING, holderTiers: HOLDER_TIERS } };
  if (at === 'GET openapi.json') return { data: openapi(), raw: true };
  if (at === 'POST feedback' || at === 'POST gpu-early-access') {
    limit(`form:${r.ip}`, 5);
    const b = obj(r.body);
    const rec = path === 'feedback'
      ? { category: str(b.category, 'category', 80), text: str(b.text, 'text', 5000, 10) }
      : { workload: str(b.workload, 'workload', 5000, 10), frequency: str(b.frequency, 'frequency', 40), scale: str(b.scale, 'scale', 200), budget: b.budget ? str(b.budget, 'budget', 40) : '' };
    run('INSERT INTO submissions (type, owner, body, created_at) VALUES (?,?,?,?)', path, p?.owner ?? null, JSON.stringify(rec), Date.now());
    return { status: 201, data: { recorded: true } };
  }

  /* site settings: public to read, changed in the admin panel */
  if (at === 'GET site') return { data: site() };
  if (at === 'POST admin/login') {
    limit(`admin:${r.ip}`, 5);
    limit('admin:all', 60); // slows guessing spread over many addresses
    return { data: adminLogin(obj(r.body).password) };
  }
  if (at === 'POST admin/logout') { adminLogout(r.headers['x-admin-token']); return { data: { signedOut: true } }; }
  if (path === 'admin/settings' && (r.method === 'GET' || r.method === 'PUT')) {
    requireAdmin(r.headers['x-admin-token']);
    return { data: r.method === 'PUT' ? saveSite(obj(r.body)) : site() };
  }

  /* wallet sign-in */
  if (at === 'GET auth/nonce') {
    limit(`auth:${r.ip}`, 20);
    const address = r.query.get('address') || '', host = r.headers.host || '';
    if (!isAddress(address)) throw bad('address must be an EVM address.');
    // The host is pinned: otherwise another site could relay our sign-in message to its visitors.
    if (!HOSTS.includes(host)) throw new ApiError(400, 'unknown_host', `Host "${host}" is not allowed. Add it to NOKIO_HOSTS.`);
    const nonce = randomBytes(16).toString('hex'), scheme = /^(localhost|127\.)/.test(host) ? 'http' : 'https';
    const message = `${host} wants you to sign in with your Ethereum account:\n${address}\n\nSign in to the ${BRAND.name} research workspace. This request costs no gas and grants no token approval.\n\nURI: ${scheme}://${host}\nVersion: 1\nChain ID: ${CHAIN.id}\nNonce: ${nonce}\nIssued At: ${new Date().toISOString()}`;
    run('DELETE FROM nonces WHERE expires < ?', Date.now());
    run('DELETE FROM sessions WHERE expires < ?', Date.now());
    run('INSERT INTO nonces VALUES (?,?,?,?)', nonce, address.toLowerCase(), message, Date.now() + NONCE_MS);
    return { data: { nonce, message } };
  }
  if (at === 'POST auth/verify') {
    limit(`auth:${r.ip}`, 20);
    const b = obj(r.body), nonce = str(b.nonce, 'nonce', 64), signature = str(b.signature, 'signature', 1000);
    const n = one('DELETE FROM nonces WHERE nonce = ? RETURNING *', nonce); // single use, whatever the outcome
    const ok = n && n.expires > Date.now() && await verifyMessage({ address: n.address, message: n.message, signature: signature as Hex }).catch(() => false);
    if (!ok) throw new ApiError(401, 'bad_signature', 'Signature verification failed.');
    const token = `ns_${randomBytes(32).toString('hex')}`, expires = Date.now() + SESSION_MS;
    run('INSERT INTO sessions VALUES (?,?,?)', sha(token), n.address, expires);
    return { data: { token, address: n.address, expires } };
  }
  if (at === 'GET auth/me') {
    if (!p) throw new ApiError(401, 'unauthenticated', 'Not signed in.');
    return { data: { address: p.owner, via: p.key ? 'api_key' : 'session', scopes: p.key?.scopes ?? SCOPES } };
  }
  if (at === 'POST auth/logout') {
    session(p);
    run('DELETE FROM sessions WHERE digest = ?', sha((r.headers['x-api-key'] || bearer(r.headers))!));
    return { data: { signedOut: true } };
  }

  /* markets: public, but a key must carry the scope */
  if (r.method === 'GET' && seg[0] === 'markets' && seg.length <= 3) {
    if (p) need(p, 'markets:read');
    if (!seg[1]) return { data: await marketData.quotes(r.query.get('symbols')?.split(',').slice(0, 50) ?? INSTRUMENTS.map(i => i.symbol)) };
    if (seg[1] === 'search' && !seg[2]) {
      const q = (r.query.get('q') || '').toLowerCase(), c = r.query.get('category');
      return { data: INSTRUMENTS.filter(i => (!c || i.category === c) && `${i.symbol} ${i.name}`.toLowerCase().includes(q)).map(({ symbol, name, category, source }) => ({ symbol, name, category, source })) };
    }
    if (!seg[2]) return { data: (await marketData.quotes([seg[1]]))[0] };
    if (seg[2] === 'candles') return { data: await marketData.candles(seg[1], r.query.get('timeframe') ?? undefined, r.query.get('limit') ?? undefined) };
  }

  /* research */
  if (r.method === 'POST' && Object.hasOwn(SYNC, path)) return { data: await runSync(need(p, 'research:run'), SYNC[path], r.body, r.headers['idempotency-key']) };
  if (at === 'POST compute/jobs') {
    const a = need(p, 'research:run'), b = obj(r.body), kind = pick(b.kind, 'kind', KINDS);
    const s = await submit(a, kind, { ...obj(b.input, 'input'), tier: b.tier, quoteId: b.quoteId }, r.headers['idempotency-key']);
    return { status: s.replayed ? 200 : 202, data: view(jobRow(s.id, a.owner)) };
  }
  if (at === 'POST compute/quote') {
    const a = need(p, 'research:run'), b = obj(r.body), kind = pick(b.kind, 'kind', KINDS), tier = tierOf(b.tier);
    const { lim, cost } = await terms(a.owner, tier);
    const hash = sha(`${kind}:${JSON.stringify(workload(kind, obj(b.input, 'input'), tier, lim))}`);
    checkBudget(a, cost);
    const id = uid('qt'), expires = Date.now() + PAYMENTS.quoteTtlSeconds * 1000;
    run('DELETE FROM quotes WHERE paid_at IS NULL AND expires < ?', Date.now() - DAY);
    run('INSERT INTO quotes (id, owner, workload_hash, tier, amount, expires) VALUES (?,?,?,?,?,?)', id, a.owner, hash, tier.id, cost, expires);
    return { status: 201, data: { quoteId: id, workloadHash: hash, tier: tier.id, amountUsdg: cost, paymentRequired: cost > 0, payFrom: a.owner, payTo: PAYMENTS.treasury || null, token: USDG.address, chainId: CHAIN.id, expiresAt: expires } };
  }
  if (at === 'POST payments/verify') {
    const a = need(p, 'research:run'), b = obj(r.body), tx = str(b.txHash, 'txHash', 66).toLowerCase();
    if (!/^0x[0-9a-f]{64}$/.test(tx)) throw bad('txHash must be a 0x-prefixed transaction hash.');
    const quote = one('SELECT * FROM quotes WHERE id = ? AND owner = ?', str(b.quoteId, 'quoteId', 40), a.owner);
    if (!quote) throw notFound('Quote not found.');
    if (quote.paid_at) return { data: { quoteId: quote.id, verified: true, txHash: quote.tx_hash } };
    if (!(quote.amount > 0)) throw bad('This quote needs no payment.');
    if (quote.expires < Date.now()) throw new ApiError(410, 'quote_expired', 'The quote has expired. Create a new one.');
    const reused = () => new ApiError(409, 'payment_reused', 'This transaction already paid for another quote.');
    if (one('SELECT 1 FROM quotes WHERE tx_hash = ?', tx)) throw reused();
    const v = await verifyUsdgPayment(tx as Hex, a.owner, quote.amount);
    if (!v.ok) throw new ApiError(422, 'payment_not_verified', v.reason || 'Payment not verified.');
    try { run('UPDATE quotes SET tx_hash = ?, paid_at = ? WHERE id = ? AND paid_at IS NULL', tx, Date.now(), quote.id); } catch { throw reused(); } // UNIQUE settles a race
    return { data: { quoteId: quote.id, verified: true, txHash: tx } };
  }
  if (at === 'GET payments') return { data: all('SELECT id AS quoteId, tier, amount, tx_hash AS txHash, paid_at AS paidAt, job_id AS jobId FROM quotes WHERE owner = ? AND paid_at IS NOT NULL ORDER BY paid_at DESC LIMIT 100', need(p, 'jobs:read').owner) };
  if (at === 'GET jobs') return { data: all('SELECT * FROM jobs WHERE owner = ? ORDER BY created_at DESC LIMIT ?', need(p, 'jobs:read').owner, int(Number(r.query.get('limit') ?? 50), 'limit', 1, 200)).map(j => view(j)) };
  if (seg[0] === 'jobs' && seg[1] && seg.length <= 3) {
    if (r.method === 'GET' && !seg[2]) return { data: view(jobRow(seg[1], need(p, 'jobs:read').owner)) };
    if (r.method === 'GET' && seg[2] === 'result') {
      const j = jobRow(seg[1], need(p, 'jobs:read').owner);
      if (j.status !== 'COMPLETED') throw new ApiError(409, 'not_ready', `The job is ${j.status}.${j.error ? ` ${j.error}` : ''}`);
      return { data: view(j, true) };
    }
    if (r.method === 'POST' && seg[2] === 'cancel') {
      const j = jobRow(seg[1], need(p, 'research:run').owner);
      if (!['QUEUED', 'RUNNING'].includes(j.status)) throw new ApiError(409, 'already_finished', `The job is already ${j.status}.`);
      if (!cancel(j.id)) { // still loading market data, not in the pool yet
        run("UPDATE jobs SET status = 'FAILED', error = 'Cancelled by the owner.' WHERE id = ?", j.id);
        if (j.quote_id) run('UPDATE quotes SET job_id = NULL WHERE id = ? AND job_id = ?', j.quote_id, j.id);
      }
      await active.get(j.id);
      return { data: view(jobRow(j.id, j.owner)) };
    }
  }

  /* strategies */
  if (at === 'POST strategies/generate') { need(p, 'research:run'); return { data: synthesize(str(obj(r.body).prompt, 'prompt', 2000)) }; }
  if (at === 'GET strategies') return { data: all('SELECT s.id, s.name, v.version, v.hash, v.created_at AS updatedAt FROM strategies s JOIN strategy_versions v ON v.strategy_id = s.id WHERE s.owner = ? AND v.version = (SELECT MAX(version) FROM strategy_versions WHERE strategy_id = s.id) ORDER BY v.created_at DESC', need(p, 'jobs:read').owner) };
  if (at === 'POST strategies') {
    const a = need(p, 'research:run'), s = strategy(obj(r.body).strategy), def = JSON.stringify(s), hash = sha(def), now = Date.now();
    let row = one('SELECT id FROM strategies WHERE owner = ? AND name = ?', a.owner, s.name);
    if (!row) {
      if (one('SELECT COUNT(*) AS n FROM strategies WHERE owner = ?', a.owner).n >= 500) throw new ApiError(409, 'limit_reached', 'At most 500 strategies per wallet.');
      row = { id: uid('str') };
      run('INSERT INTO strategies VALUES (?,?,?,?)', row.id, a.owner, s.name, now);
    }
    const last = one('SELECT version, hash FROM strategy_versions WHERE strategy_id = ? ORDER BY version DESC LIMIT 1', row.id);
    if (last?.hash === hash) return { data: { id: row.id, version: last.version, hash } };
    const version = (last?.version ?? 0) + 1;
    run('INSERT INTO strategy_versions VALUES (?,?,?,?,?)', row.id, version, hash, def, now);
    return { status: 201, data: { id: row.id, version, hash } };
  }
  if (r.method === 'GET' && seg[0] === 'strategies' && seg.length === 2) {
    const s = one('SELECT * FROM strategies WHERE id = ? AND owner = ?', seg[1], need(p, 'jobs:read').owner);
    if (!s) throw notFound('Strategy not found.');
    const versions = all('SELECT * FROM strategy_versions WHERE strategy_id = ? ORDER BY version DESC', s.id);
    return { data: { id: s.id, name: s.name, versions: versions.map(v => ({ version: v.version, hash: v.hash, createdAt: v.created_at, definition: JSON.parse(v.definition) })) } };
  }

  /* agents and keys: wallet session only */
  if (at === 'GET agents') return { data: all('SELECT id, name, description, created_at AS createdAt FROM agents WHERE owner = ? ORDER BY created_at DESC', session(p).owner) };
  if (at === 'POST agents') {
    const a = session(p), b = obj(r.body);
    const ag = { id: uid('agt'), name: str(b.name, 'name', 80), description: b.description ? str(b.description, 'description', 500) : '', createdAt: Date.now() };
    if (one('SELECT COUNT(*) AS n FROM agents WHERE owner = ?', a.owner).n >= 50) throw new ApiError(409, 'limit_reached', 'At most 50 agents per wallet.');
    run('INSERT INTO agents VALUES (?,?,?,?,?)', ag.id, a.owner, ag.name, ag.description, ag.createdAt);
    return { status: 201, data: ag };
  }
  if (at === 'GET api-keys') return { data: all('SELECT * FROM api_keys WHERE owner = ? ORDER BY created_at DESC', session(p).owner).map(keyView) };
  if (at === 'POST api-keys') {
    const a = session(p), b = obj(r.body), agentId = str(b.agentId, 'agentId', 40);
    if (!one('SELECT 1 FROM agents WHERE id = ? AND owner = ?', agentId, a.owner)) throw notFound('Agent not found.');
    if (!Array.isArray(b.scopes) || !b.scopes.length) throw bad('scopes must list at least one scope.');
    const scopes = [...new Set(b.scopes.map((s: unknown) => pick(s, 'scope', SCOPES)))];
    if (one('SELECT COUNT(*) AS n FROM api_keys WHERE owner = ? AND revoked = 0', a.owner).n >= 25) throw new ApiError(409, 'limit_reached', 'At most 25 active keys per wallet.');
    const secret = `nk_live_${randomBytes(24).toString('hex')}`, id = uid('key');
    run('INSERT INTO api_keys (id, owner, agent_id, name, prefix, digest, scopes, per_job, daily, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      id, a.owner, agentId, str(b.name, 'name', 80), secret.slice(0, 14), sha(secret), JSON.stringify(scopes), num(b.perJob, 'perJob', 0, 1e6), num(b.daily, 'daily', 0, 1e6), Date.now());
    return { status: 201, data: { key: keyView(one('SELECT * FROM api_keys WHERE id = ?', id)), secret } };
  }
  if (r.method === 'DELETE' && seg[0] === 'api-keys' && seg.length === 2) {
    if (!run('UPDATE api_keys SET revoked = 1 WHERE id = ? AND owner = ?', seg[1], session(p).owner).changes) throw notFound('Key not found.');
    return { data: { revoked: true } };
  }
  if (at === 'GET admin/overview') {
    if (!ADMINS.includes(session(p).owner)) throw new ApiError(403, 'forbidden', 'This wallet is not an admin.');
    return { data: {
      jobs: all('SELECT status, COUNT(*) AS n FROM jobs GROUP BY status'),
      revenueUsdg: one('SELECT COALESCE(SUM(amount), 0) AS s FROM quotes WHERE paid_at IS NOT NULL').s,
      submissions: all('SELECT * FROM submissions ORDER BY created_at DESC LIMIT 200').map(s => ({ ...s, body: JSON.parse(s.body) })),
    } };
  }

  if (path === 'mcp') {
    if (r.method !== 'POST') throw new ApiError(405, 'method_not_allowed', 'Send JSON-RPC 2.0 messages with POST.');
    if (r.headers.origin && !HOSTS.includes(r.headers.origin.replace(/^https?:\/\//, ''))) throw new ApiError(403, 'forbidden_origin', 'This origin is not allowed.');
    if (!p) throw new ApiError(401, 'unauthenticated', 'Send your key as X-API-Key or Authorization: Bearer.');
    const m = await mcp(p, r.body);
    return { status: m === null ? 202 : 200, data: m, raw: true };
  }
  throw notFound(`No route for ${r.method} /api/v1/${path}.`);
}

export async function handle(r: ApiRequest): Promise<ApiResponse> {
  const requestId = uid('req');
  try {
    const { data, status = 200, raw } = await route(r);
    return { status, body: raw ? data : { ok: true, requestId, data } };
  } catch (e) {
    if (e instanceof ApiError) return { status: e.status, body: { ok: false, requestId, error: { code: e.code, message: e.message, ...(e.details === undefined ? {} : { details: e.details }) } } };
    console.error(requestId, e);
    return { status: 500, body: { ok: false, requestId, error: { code: 'internal', message: 'Something went wrong on the server.' } } };
  }
}
