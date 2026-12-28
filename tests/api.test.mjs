import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import circleHandler, { circleEnabled } from '../api/circle.js';
import aiHandler from '../api/ai.js';

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) {
      this.statusCode = code;
      return { json: (data) => { this.body = data; } };
    },
  };
}

test('root circle function is disabled in production with 410', async () => {
  const saved = { ...process.env };
  delete process.env.STUDYPULSE_ENABLE_LOCAL_CIRCLE;
  try {
    for (const req of [
      { method: 'GET', url: '/api/circle?code=TEST12', query: { code: 'TEST12' } },
      { method: 'POST', url: '/api/circle', body: { code: 'TEST12', action: 'join', memberId: 'm1', name: 'Ada' } },
    ]) {
      const res = mockRes();
      await circleHandler(req, res);
      assert.equal(res.statusCode, 410);
      assert.equal(res.body.code, 'circle-disabled');
      assert.equal(res.body.members, undefined);
    }
    // The local flag cannot re-enable it on Vercel or in production.
    assert.equal(circleEnabled({ STUDYPULSE_ENABLE_LOCAL_CIRCLE: '1', VERCEL: '1' }), false);
    assert.equal(circleEnabled({ STUDYPULSE_ENABLE_LOCAL_CIRCLE: '1', VERCEL_ENV: 'preview' }), false);
    assert.equal(circleEnabled({ STUDYPULSE_ENABLE_LOCAL_CIRCLE: '1', NODE_ENV: 'production' }), false);
    assert.equal(circleEnabled({ STUDYPULSE_ENABLE_LOCAL_CIRCLE: '1' }), true);
    assert.equal(circleEnabled({}), false);
  } finally {
    process.env = saved;
  }
});

test('local circle store still works for the static proof server when opted in', async () => {
  const saved = { ...process.env };
  process.env.STUDYPULSE_ENABLE_LOCAL_CIRCLE = '1';
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  delete process.env.NODE_ENV;
  try {
    const code = 'TEST' + Math.random().toString(36).slice(2, 6).toUpperCase();
    let res = mockRes();
    await circleHandler({ method: 'POST', url: '/api/circle', body: { code, action: 'join', memberId: 'm1', name: 'Ada', topic: 'Limits', progress: 10 } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.members.length, 1);
    assert.equal(res.body.members[0].name, 'Ada');

    res = mockRes();
    await circleHandler({ method: 'POST', url: '/api/circle', body: { code, action: 'message', memberId: 'm1', name: 'Ada', text: 'Still here' } }, res);
    assert.ok(res.body.messages.some(m => m.text === 'Still here'));

    res = mockRes();
    await circleHandler({ method: 'POST', url: '/api/circle', body: { code, action: 'resource', memberId: 'm1', name: 'Ada', kind: 'note', title: 'Limit rules', topic: 'Limits' } }, res);
    assert.ok(res.body.resources.some(r => r.title === 'Limit rules'));

    res = mockRes();
    await circleHandler({ method: 'GET', url: `/api/circle?code=${code}`, query: { code } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.code, code);
  } finally {
    process.env = saved;
  }
});

test('vercel.json security headers cover pdf worker, blob, data, fonts and Convex', async () => {
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const headers = Object.fromEntries(
    config.headers.flatMap(entry => entry.headers.map(h => [h.key, h.value])),
  );
  const csp = headers['Content-Security-Policy'];
  assert.ok(csp);
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /worker-src 'self' blob:/);
  assert.match(csp, /img-src 'self' data: blob:/);
  assert.match(csp, /font-src 'self' data:/);
  assert.match(csp, /wss:\/\/[^;]*\.convex\.cloud/);
  assert.match(csp, /https:\/\/[^;]*\.convex\.cloud/);
  // pdf.js probes eval support and falls back; the policy must not
  // re-enable eval for it.
  assert.ok(!csp.includes('unsafe-eval'));
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.equal(headers['Referrer-Policy'], 'no-referrer');
  assert.match(headers['Permissions-Policy'], /camera=\(\)/);
  assert.match(headers['Permissions-Policy'], /geolocation=\(\)/);
});

test('root AI function requires consent and returns honest local fallback', async () => {
  const previous = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const res = mockRes();
    await aiHandler({ method: 'POST', url: '/api/ai', body: { topic: 'Limits', style: 'analogy' } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.mode, 'local-fallback');
    assert.equal(res.body.code, 'consent-required');

    // Consent without a stored credential is still refused.
    const material = 'Integration by parts: choose u so it simplifies when differentiated. '
      + 'For x times e to the x, u equals x and dv equals e to the x dx. '
      + 'The common trap is choosing u as the exponential, which never simplifies.';
    const res2 = mockRes();
    await aiHandler({ method: 'POST', url: '/api/ai', body: { task: 'explain', consent: true, material } }, res2);
    assert.equal(res2.statusCode, 401);
    assert.equal(res2.body.code, 'auth-required');
  } finally {
    if (previous) process.env.GEMINI_API_KEY = previous;
  }
});
