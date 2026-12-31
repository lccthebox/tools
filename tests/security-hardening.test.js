const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const security = require('../server/talkflow/security');
const status = require('../api/talkflow/status');

test('malformed session cookies return an unauthenticated status and protected 401', () => {
  const previous = process.env.TALKFLOW_SESSION_SECRET;
  process.env.TALKFLOW_SESSION_SECRET = 'local-security-regression-secret';
  try {
    for (const value of ['%ZZ', '%', '%E0%A4%A']) {
      const request = { method: 'GET', headers: { cookie: `__Host-talkflow_session=${value}` } };
      const response = { setHeader() {}, end(body) { this.body = JSON.parse(body); } };
      status(request, response);
      assert.equal(response.statusCode, 200);
      assert.equal(response.body.authenticated, false);
      assert.equal(security.requireSession(request, response), false);
      assert.equal(response.statusCode, 401);
    }
    const token = security.createSession();
    assert.equal(security.verifySession({ headers: { cookie: `other=%ZZ; ${security.sessionCookie(token).split(';')[0]}` } }), true);
    assert.equal(security.verifySession({ headers: { cookie: `__Host-talkflow_session=${token}tampered` } }), false);
  } finally {
    if (previous === undefined) delete process.env.TALKFLOW_SESSION_SECRET;
    else process.env.TALKFLOW_SESSION_SECRET = previous;
  }
});

// Policy and reasons: talkflow/TALKFLOW-CSP-20261229.md. Change both together with vercel.json.
const TALKFLOW_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' https: data: blob:",
  "font-src 'self' https://fonts.gstatic.com data:",
  "connect-src 'self' https://api.github.com",
  "frame-src 'none'",
  "media-src 'self' blob:",
  "worker-src 'none'",
  "form-action 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'"
].join('; ');

test('TalkFlow HTML routes enforce the full resource policy with no report-only leftover', () => {
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../vercel.json'), 'utf8'));
  const rules = config.headers.filter(entry => entry.source === '/talkflow/(.*)');
  assert.equal(rules.length, 1);
  const headers = Object.fromEntries(rules[0].headers.map(({ key, value }) => [key, value]));
  assert.equal(headers['Content-Security-Policy'], TALKFLOW_CSP);
  assert.equal(headers['X-Frame-Options'], 'DENY');

  // One enforced header only: a duplicate or a report-only copy anywhere would blur what is enforced.
  const policyKeys = config.headers.flatMap(entry => entry.headers)
    .map(({ key }) => key.toLowerCase()).filter(key => key.startsWith('content-security-policy'));
  assert.deepEqual(policyKeys, ['content-security-policy']);
});
