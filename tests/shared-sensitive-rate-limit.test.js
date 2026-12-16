const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const crypto = require('node:crypto');
const { createSensitiveLimiter } = require('../server/talkflow/shared-rate-limit');

const config = { url: 'https://oualwikibctxvlscpuyn.supabase.co', key: 'synthetic-service-key', secret: 'synthetic-hmac-secret', environment: 'production' };
const request = (address = '192.0.2.8') => ({ headers: { 'x-vercel-forwarded-for': address, 'x-forwarded-for': '198.51.100.3' } });
const response = () => ({ headers: {}, setHeader(key, value) { this.headers[key] = value; }, end(value) { this.body = JSON.parse(value); } });
const decision = (body, allowed = true) => ({ allowed, retry_after: allowed ? 0 : body.p_scope === 'login' ? 900 : 60, scope: body.p_scope, environment: body.p_environment, limit: body.p_scope === 'login' ? 5 : 30, window_seconds: body.p_scope === 'login' ? 900 : 60 });
const ok = (value) => ({ ok: true, json: async () => value });

test('instances consult one shared quota and cache denials only until the DB retry duration', async () => {
  let calls = 0, time = 0;
  const payloads = [];
  const fetchImpl = async (_url, options) => { const body = JSON.parse(options.body); payloads.push(body); calls += 1; return ok(decision(body, calls <= 5)); };
  const first = createSensitiveLimiter({ fetchImpl, readConfiguration: () => config, clock: () => time });
  const second = createSensitiveLimiter({ fetchImpl, readConfiguration: () => config, clock: () => time });
  let granted = 0;
  for (let i = 0; i < 6; i += 1) granted += Number(await (i % 2 ? first : second)(request(), response(), 'login'));
  assert.equal(granted, 5);
  const cached = response();
  assert.equal(await first(request(), cached, 'login'), false);
  assert.equal(calls, 6);
  assert.equal(cached.statusCode, 429);
  assert.equal(cached.headers['retry-after'], '900');
  time = 900001;
  await first(request(), response(), 'login');
  assert.equal(calls, 7, 'a local counter cannot create another full denial window');
  assert.equal(payloads[0].p_bucket_hash, payloads[1].p_bucket_hash);
  assert.match(payloads[0].p_bucket_hash, /^[0-9a-f]{64}$/);
  assert.equal(JSON.stringify(payloads).includes('192.0.2.8'), false);
  assert.equal(JSON.stringify(payloads).includes(config.secret), false);
});

test('scope/environment and trusted IP are isolated without accepting a spoofed forwarded header', async () => {
  const payloads = [];
  let environment = 'production';
  const limiter = createSensitiveLimiter({ readConfiguration: () => ({ ...config, environment }), fetchImpl: async (_url, options) => { const body = JSON.parse(options.body); payloads.push(body); return ok(decision(body)); } });
  await limiter(request(), response(), 'login');
  const spoofed = request(); spoofed.headers['x-forwarded-for'] = '203.0.113.99';
  await limiter(spoofed, response(), 'login');
  assert.equal(payloads[0].p_bucket_hash, payloads[1].p_bucket_hash);
  environment = 'preview';
  await limiter(request(), response(), 'login');
  assert.notEqual(payloads[0].p_bucket_hash, payloads[2].p_bucket_hash);
  await limiter(request(), response(), 'messages');
  assert.notEqual(payloads[2].p_bucket_hash, payloads[3].p_bucket_hash);
  await limiter(request('2001:db8::1'), response(), 'messages');
  await limiter(request('2001:0db8:0000:0000:0000:0000:0000:0001'), response(), 'messages');
  assert.equal(payloads[4].p_bucket_hash, payloads[5].p_bucket_hash);
});

test('invalid client identities do not throw or create unbounded shared keys', async () => {
  let calls = 0;
  const limiter = createSensitiveLimiter({ readConfiguration: () => config, fetchImpl: async () => { calls += 1; return ok({}); } });
  for (const address of ['not-an-ip', 'fe80::1%eth0', '']) {
    const reply = response();
    assert.equal(await limiter({ headers: { 'x-vercel-forwarded-for': address }, socket: {} }, reply, 'login'), false);
    assert.equal(reply.statusCode, 503);
  }
  assert.equal(calls, 0);
});

test('malformed or mismatched replies fail closed and do not become cached approvals', async () => {
  for (const payload of [null, [], {}, { allowed: true }, { ...decision({ p_scope: 'login', p_environment: 'production' }), scope: 'messages' }, { ...decision({ p_scope: 'login', p_environment: 'production' }), retry_after: 1 }, { ...decision({ p_scope: 'login', p_environment: 'production' }, false), retry_after: 901 }]) {
    const limiter = createSensitiveLimiter({ readConfiguration: () => config, fetchImpl: async () => ok(payload) });
    const reply = response();
    assert.equal(await limiter(request(), reply, 'login'), false);
    assert.equal(reply.statusCode, 503);
    assert.equal(reply.body.error.type, 'rate_limit_unavailable');
  }
});

test('missing configuration, rejected RPC and stalled response bodies never grant quota', async () => {
  const missing = createSensitiveLimiter({ readConfiguration: () => null, fetchImpl: async () => { throw Error('must not fetch'); } });
  assert.equal(await missing(request(), response(), 'login'), false);
  for (const fetchImpl of [async () => ({ ok: false }), async () => { throw Error('network'); }, async () => new Promise(() => {}), async () => ({ ok: true, json: () => new Promise(() => {}) })]) {
    const limiter = createSensitiveLimiter({ readConfiguration: () => config, fetchImpl, timeoutMs: 10 });
    const reply = response();
    assert.equal(await limiter(request(), reply, 'login'), false);
    assert.equal(reply.statusCode, 503);
  }
});

test('shared store failure stops password derivation and paid AI while preserving auth/CSRF precedence', async () => {
  const variables = { SUPABASE_URL: config.url, SUPABASE_SERVICE_ROLE_KEY: config.key, TALKFLOW_SESSION_SECRET: config.secret, ANTHROPIC_API_KEY: 'synthetic-ai-key', TALKFLOW_APP_EVENTS: 'off', VERCEL_ENV: 'production' };
  const previous = Object.fromEntries([...Object.keys(variables), 'TALKFLOW_ADMIN_PASSWORD_HASH'].map(key => [key, process.env[key]]));
  const previousFetch = globalThis.fetch, derive = crypto.scryptSync;
  const salt = Buffer.from('synthetic-salt');
  const hash = derive('synthetic-password', salt, 32, { N: 1024, r: 8, p: 1 });
  let derived = 0, rpcCalls = 0, paidCalls = 0;
  try {
    Object.assign(process.env, variables);
    process.env.TALKFLOW_ADMIN_PASSWORD_HASH = `scrypt$1024$8$1$${salt.toString('base64url')}$${hash.toString('base64url')}`;
    crypto.scryptSync = (...args) => { derived += 1; return derive(...args); };
    globalThis.fetch = async (url) => { if (String(url).includes('/rpc/reserve_talkflow_sensitive_rate_limit')) rpcCalls += 1; else paidCalls += 1; return { ok: false, status: 503 }; };
    const security = require('../server/talkflow/security');
    const login = require('../api/talkflow/login'), messages = require('../api/talkflow/messages');
    const makeRequest = (body, authenticated = false) => {
      const value = Readable.from([JSON.stringify(body)]); value.method = 'POST';
      value.headers = { ...request().headers, host: 'fixture.invalid', origin: 'https://fixture.invalid', 'x-talkflow-request': 'app' };
      if (authenticated) value.headers.cookie = security.sessionCookie(security.createSession()).split(';')[0];
      return value;
    };
    const loginReply = response(); await login(makeRequest({ password: 'synthetic-password' }), loginReply);
    assert.equal(loginReply.statusCode, 503); assert.equal(derived, 0);
    const aiReply = response(); await messages(makeRequest({ model: 'claude-sonnet-4-6' }, true), aiReply);
    assert.equal(aiReply.statusCode, 503); assert.equal(paidCalls, 0); assert.equal(rpcCalls, 2);
    const expired = response(); await messages(makeRequest({}), expired); assert.equal(expired.statusCode, 401); assert.equal(rpcCalls, 2);
    const wrongOrigin = makeRequest({}, true); wrongOrigin.headers.origin = 'https://external.invalid';
    const rejected = response(); await messages(wrongOrigin, rejected); assert.equal(rejected.statusCode, 403); assert.equal(rpcCalls, 2);
  } finally {
    globalThis.fetch = previousFetch; crypto.scryptSync = derive;
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
