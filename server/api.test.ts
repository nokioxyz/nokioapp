// Offline API tests: in-memory database, synthetic instruments, stubbed chain RPC.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { encodeAbiParameters, encodeEventTopics, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

process.env.NOKIO_DB = ':memory:';
process.env.NOKIO_HOSTS = 'app.test';
process.env.NOKIO_ADMIN_PASSWORD = 'test-password';
const admin = privateKeyToAccount(generatePrivateKey());
process.env.NOKIO_ADMINS = admin.address;
const { handle } = await import('./app.ts');
const { PAYMENTS, USDG } = await import('../src/config.ts');
const { erc20 } = await import('../src/lib/chain.ts');
const { DEFAULT_STRATEGY } = await import('../src/lib/synth.ts');

type Opt = { body?: unknown; token?: string; key?: string; host?: string; headers?: Record<string, string>; ip?: string };
let ips = 0;
async function call(line: string, o: Opt = {}) {
  const [method, url] = line.split(' '), u = new URL(`http://x/api/v1${url}`);
  const r = await handle({ method, path: u.pathname, query: u.searchParams, body: o.body, ip: o.ip ?? `t${ips++}`, headers: { host: o.host ?? 'app.test', ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.key ? { 'x-api-key': o.key } : {}), ...o.headers } });
  const b = r.body as any;
  return { status: r.status, body: b, data: b?.data, code: b?.error?.code as string | undefined };
}
async function signIn(acct = privateKeyToAccount(generatePrivateKey())) {
  const c = (await call(`GET /auth/nonce?address=${acct.address}`)).data;
  const v = await call('POST /auth/verify', { body: { nonce: c.nonce, signature: await acct.signMessage({ message: c.message }) } });
  assert.equal(v.status, 200);
  return { acct, token: v.data.token as string };
}
async function newKey(token: string, over = {}) {
  const a = (await call('POST /agents', { token, body: { name: 'bot' } })).data;
  const k = await call('POST /api-keys', { token, body: { agentId: a.id, name: 'k', scopes: ['markets:read', 'research:run', 'jobs:read'], perJob: 2, daily: 3, ...over } });
  assert.equal(k.status, 201);
  return { secret: k.data.secret as string, id: k.data.key.id as string };
}
const strat = { ...DEFAULT_STRATEGY, symbol: 'NVDA' };
const sim = { assets: [{ symbol: 'NVDA', weight: 1 }], horizon: 20, paths: 200 };
let user: Awaited<ReturnType<typeof signIn>>, key: Awaited<ReturnType<typeof newKey>>;
before(async () => { user = await signIn(); key = await newKey(user.token); });

test('sign-in: nonce is single use, wrong signer and unknown host are refused', async () => {
  const a = privateKeyToAccount(generatePrivateKey()), other = privateKeyToAccount(generatePrivateKey());
  assert.equal((await call(`GET /auth/nonce?address=${a.address}`, { host: 'evil.test' })).code, 'unknown_host');
  const c = (await call(`GET /auth/nonce?address=${a.address}`)).data;
  assert.equal((await call('POST /auth/verify', { body: { nonce: c.nonce, signature: await other.signMessage({ message: c.message }) } })).status, 401);
  assert.equal((await call('POST /auth/verify', { body: { nonce: c.nonce, signature: await a.signMessage({ message: c.message }) } })).status, 401);
  const s = await signIn(a);
  assert.equal((await call('GET /auth/me', { token: s.token })).data.address, a.address.toLowerCase());
  await call('POST /auth/logout', { token: s.token });
  assert.equal((await call('GET /auth/me', { token: s.token })).status, 401);
});

test('keys: scopes, revocation, no account access, owner isolation', async () => {
  const ro = await newKey(user.token, { scopes: ['markets:read'] });
  assert.equal((await call('GET /markets/NVDA', { key: ro.secret })).status, 200);
  assert.equal((await call('POST /simulations', { key: ro.secret, body: sim })).code, 'missing_scope');
  assert.equal((await call('GET /api-keys', { key: key.secret })).code, 'session_required');
  assert.ok(!JSON.stringify((await call('GET /api-keys', { token: user.token })).body).includes(ro.secret));
  const stranger = await signIn();
  assert.equal((await call(`DELETE /api-keys/${ro.id}`, { token: stranger.token })).status, 404);
  assert.equal((await call(`DELETE /api-keys/${ro.id}`, { token: user.token })).status, 200);
  assert.equal((await call('GET /markets/NVDA', { key: ro.secret })).code, 'invalid_key');
  const j = await call('POST /simulations', { key: key.secret, body: sim });
  assert.equal((await call(`GET /jobs/${j.data.id}`, { token: stranger.token })).status, 404);
});

test('research endpoints return deterministic results', async () => {
  const b = await call('POST /backtests', { key: key.secret, body: { strategy: strat } });
  assert.equal(b.status, 200, JSON.stringify(b.body.error));
  assert.equal(b.data.result.splits.length, 3);
  assert.deepEqual(b.data.result.sources, { NVDA: 'SYNTHETIC' });
  const o = await call('POST /optimizations', { key: key.secret, body: { strategy: strat, maxEvals: 20 } });
  assert.equal(o.data.result.evaluated, 20);
  const s1 = await call('POST /simulations', { key: key.secret, body: sim }), s2 = await call('POST /simulations', { key: key.secret, body: sim });
  assert.equal(s1.data.result.median, s2.data.result.median);
  assert.equal(s1.data.inputHash, s2.data.inputHash);
  const p = await call('POST /portfolio/analyze', { key: key.secret, body: { assets: [{ symbol: 'NVDA', weight: 1 }, { symbol: 'GLD', weight: 1 }] } });
  assert.equal(p.data.result.hhi, 0.5);
});

test('bad input is refused with 400, never 500', async () => {
  const bads: [string, unknown][] = [
    ['/backtests', null], ['/backtests', []], ['/backtests', { strategy: { ...strat, symbol: 'NOPE' } }], ['/backtests', { strategy: { ...strat, symbol: '%' } }],
    ['/backtests', { strategy: { ...strat, entry: [] } }], ['/backtests', { strategy: { ...strat, indicators: [{ id: '__proto__', type: 'EMA', period: 5 }] } }],
    ['/backtests', { strategy: strat, bars: 5000 }], ['/backtests', { strategy: strat, tier: 'gpu' }],
    ['/optimizations', { strategy: strat, ranges: [{ target: 'stop_loss', min: 0, max: 1, step: 0 }] }],
    ['/simulations', { ...sim, paths: 5000 }], ['/simulations', { ...sim, assets: [] }], ['/simulations', { ...sim, seed: 'x' }], ['/simulations', { ...sim, assets: [{ symbol: 'NVDA', weight: 0 }] }],
  ];
  for (const [path, body] of bads) { const r = await call(`POST ${path}`, { key: key.secret, body }); assert.equal(r.status, 400, `${path} ${JSON.stringify(body)?.slice(0, 80)} -> ${r.status}`); }
  assert.equal((await call('GET /markets/%E0%A4%A')).status, 400);
  assert.equal((await call('GET /constructor')).status, 404);
  assert.equal((await call('POST /simulations', { body: sim })).status, 401);
});

test('async jobs, idempotency and cancel', async () => {
  const h = { 'idempotency-key': 'same' }, body = { kind: 'simulate', input: sim };
  const [a, b] = await Promise.all([call('POST /compute/jobs', { key: key.secret, body, headers: h }), call('POST /compute/jobs', { key: key.secret, body, headers: h })]);
  assert.equal(a.data.id, b.data.id);
  assert.equal((await call('POST /compute/jobs', { key: key.secret, body: { kind: 'simulate', input: { ...sim, seed: 9 } }, headers: h })).code, 'idempotency_conflict');
  let s = '';
  for (let i = 0; i < 100 && s !== 'COMPLETED'; i++) { await new Promise(r => setTimeout(r, 50)); s = (await call(`GET /jobs/${a.data.id}`, { key: key.secret })).data.status; }
  assert.equal(s, 'COMPLETED');
  assert.ok((await call(`GET /jobs/${a.data.id}/result`, { key: key.secret })).data.result.median > 0);
  const big = await call('POST /compute/jobs', { key: key.secret, body: { kind: 'simulate', tier: 'deep', input: { assets: ['NVDA', 'AMD', 'AAPL', 'MSFT', 'TSLA'].map(symbol => ({ symbol, weight: 1 })), paths: 10000, horizon: 365 } } });
  assert.equal(big.status, 202);
  const c = await call(`POST /jobs/${big.data.id}/cancel`, { key: key.secret });
  assert.equal(c.data.status, 'FAILED'); assert.match(c.data.error, /Cancelled/);
  assert.equal((await call(`GET /jobs/${big.data.id}/result`, { key: key.secret })).code, 'not_ready');
});

test('strategies are versioned', async () => {
  const s1 = await call('POST /strategies', { key: key.secret, body: { strategy: strat } });
  assert.equal((await call('POST /strategies', { key: key.secret, body: { strategy: strat } })).data.version, 1);
  assert.equal((await call('POST /strategies', { key: key.secret, body: { strategy: { ...strat, stopLossPct: 0.1 } } })).data.version, 2);
  assert.equal((await call(`GET /strategies/${s1.data.id}`, { key: key.secret })).data.versions.length, 2);
  assert.equal((await call('POST /strategies/generate', { key: key.secret, body: { prompt: 'SMA 20/50 on NVDA' } })).data.strategy.symbol, 'NVDA');
});

test('MCP: handshake, tools, scope errors', async () => {
  const rpc = (method: string, params = {}, k = key.secret) => call('POST /mcp', { key: k, body: { jsonrpc: '2.0', id: 1, method, params } });
  assert.equal((await rpc('initialize', { protocolVersion: '2025-03-26' })).body.result.protocolVersion, '2025-03-26');
  assert.equal((await call('POST /mcp', { key: key.secret, body: { jsonrpc: '2.0', method: 'notifications/initialized' } })).status, 202);
  assert.equal((await rpc('tools/list')).body.result.tools.length, 5);
  const args: Record<string, object> = { get_market_data: { symbol: 'NVDA', limit: 5 }, run_backtest: { strategy: strat }, optimize_strategy: { strategy: strat }, simulate_market: sim, analyze_portfolio: { assets: sim.assets } };
  for (const [name, a] of Object.entries(args)) { const r = (await rpc('tools/call', { name, arguments: a })).body.result; assert.ok(!r.isError, `${name}: ${r.content[0].text.slice(0, 200)}`); assert.ok(r.content[0].text.length < 20000, name); }
  const ro = await newKey(user.token, { scopes: ['markets:read'] });
  assert.match((await rpc('tools/call', { name: 'run_backtest', arguments: args.run_backtest }, ro.secret)).body.result.content[0].text, /missing_scope/);
  assert.equal((await call('POST /mcp', { key: key.secret, headers: { origin: 'https://evil.test' }, body: {} })).code, 'forbidden_origin');
  assert.equal((await rpc('nope')).body.error.code, -32601);
});

test('forms, admin access and rate limit', async () => {
  const f = { category: 'Markets', text: 'please add more pairs' };
  for (let i = 0; i < 5; i++) assert.equal((await call('POST /feedback', { body: f, ip: 'spam' })).status, 201);
  assert.equal((await call('POST /feedback', { body: f, ip: 'spam' })).status, 429);
  assert.equal((await call('GET /admin/overview', { token: user.token })).status, 403);
  assert.equal((await call('GET /admin/overview', { token: (await signIn(admin)).token })).data.submissions.length, 5);
});

test('payments: quote, on-chain check, replay, reuse and key limits', async () => {
  const treasury = privateKeyToAccount(generatePrivateKey()).address, realFetch = globalThis.fetch;
  const paid = new Map<string, bigint>(); // tx hash -> amount in minor units
  globalThis.fetch = (async (_u: unknown, init: RequestInit) => {
    const q = JSON.parse(String(init.body)), amount = paid.get(q.params[0]);
    const log = amount === undefined ? null : { address: USDG.address, topics: encodeEventTopics({ abi: erc20, eventName: 'Transfer', args: { from: user.acct.address, to: treasury } }), data: encodeAbiParameters([{ type: 'uint256' }], [amount]), blockNumber: '0x1', logIndex: '0x0', transactionIndex: '0x0', transactionHash: q.params[0], blockHash: q.params[0], removed: false };
    const result = log && { status: '0x1', logs: [log], blockNumber: '0x1', transactionIndex: '0x0', transactionHash: q.params[0], blockHash: q.params[0], gasUsed: '0x1', cumulativeGasUsed: '0x1', effectiveGasPrice: '0x1', type: '0x2', from: user.acct.address, to: USDG.address, logsBloom: '0x', contractAddress: null };
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: q.id, result }), { headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  Object.assign(PAYMENTS, { enabled: true, treasury });
  try {
    const k = (await newKey(user.token)).secret, tx = (c: string) => `0x${c.repeat(64)}` as Hex;
    assert.equal((await call('POST /simulations', { key: k, body: sim })).status, 200, 'free tier stays free');
    assert.equal((await call('POST /simulations', { key: k, body: { ...sim, tier: 'advanced' } })).status, 402);
    assert.equal((await call('POST /compute/quote', { key: k, body: { kind: 'simulate', tier: 'deep', input: sim } })).code, 'per_job_limit');
    const quote = async () => (await call('POST /compute/quote', { key: k, body: { kind: 'simulate', tier: 'advanced', input: sim } })).data;
    const q1 = await quote(), q2 = await quote();
    assert.equal(q1.amountUsdg, 1.99);
    const verify = (quoteId: string, txHash: Hex) => call('POST /payments/verify', { key: k, body: { quoteId, txHash } });
    paid.set(tx('a'), 1_989_999n); assert.equal((await verify(q1.quoteId, tx('a'))).code, 'payment_not_verified');
    paid.set(tx('b'), 1_990_000n);
    const race = await Promise.all([verify(q1.quoteId, tx('b')), verify(q2.quoteId, tx('b'))]);
    assert.deepEqual(race.map(r => r.status).sort(), [200, 409], 'one transfer pays for one quote');
    const good = race[0].status === 200 ? q1 : q2;
    const spend = (input: object) => call('POST /simulations', { key: k, body: { ...input, tier: 'advanced', quoteId: good.quoteId } });
    assert.equal((await spend({ ...sim, seed: 7 })).code, 'quote_invalid', 'quote is bound to its workload');
    const twice = await Promise.all([spend(sim), spend(sim)]);
    assert.equal(twice.filter(r => r.status === 200).length, 1, 'a quote runs one job');
    assert.equal((await call('POST /compute/quote', { key: k, body: { kind: 'simulate', tier: 'advanced', input: sim } })).code, 'daily_limit');
    assert.equal((await call('GET /payments', { token: user.token })).data.length, 1);
  } finally { Object.assign(PAYMENTS, { enabled: false, treasury: '' }); globalThis.fetch = realFetch; }
});

test('admin: password sign-in, validation, saved settings and logout', async () => {
  const before = (await call('GET /site')).data, ca = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168';
  const body = { ca, x: '@nokioxyz', github: 'github.com/nokio/app/' };
  assert.equal((await call('POST /admin/login', { body: { password: 'nope' } })).code, 'wrong_password');
  assert.equal((await call('PUT /admin/settings', { body })).status, 401);
  assert.equal((await call('PUT /admin/settings', { body, token: user.token })).status, 401);
  const h = { 'x-admin-token': (await call('POST /admin/login', { body: { password: 'test-password' } })).data.token };
  assert.equal((await call('GET /auth/me', { token: h['x-admin-token'] })).status, 401); // not a wallet session
  for (const b of [{ ...body, ca: '0x123' }, { ...body, ca: ca.replace('D0400', 'd0400') }, { ...body, x: 'javascript:alert(1)' }, { ...body, x: 'https://x.com.evil.test/a' }, { ...body, github: 'https://github.com' }, { ca }])
    assert.equal((await call('PUT /admin/settings', { body: b, headers: h })).status, 400);
  assert.deepEqual((await call('GET /site')).data, before);
  const want = { ca, x: 'https://x.com/nokioxyz', github: 'https://github.com/nokio/app' };
  assert.deepEqual((await call('PUT /admin/settings', { body, headers: h })).data, want);
  assert.deepEqual((await call('GET /site')).data, want);
  assert.equal((await call('PUT /admin/settings', { body: { ca: '', x: '', github: '' }, headers: h })).data.ca, '');
  process.env.NOKIO_ADMIN_PASSWORD = 'changed';
  assert.equal((await call('GET /admin/settings', { headers: h })).status, 401);
  process.env.NOKIO_ADMIN_PASSWORD = 'test-password';
  await call('POST /admin/logout', { headers: h });
  assert.equal((await call('GET /admin/settings', { headers: h })).status, 401);
  for (let i = 0; i < 5; i++) await call('POST /admin/login', { body: { password: 'x' }, ip: 'guess' });
  assert.equal((await call('POST /admin/login', { body: { password: 'test-password' }, ip: 'guess' })).status, 429);
});
