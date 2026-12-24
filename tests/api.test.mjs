import test from 'node:test';
import assert from 'node:assert/strict';
import circleHandler from '../api/circle.js';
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

test('root circle function joins, messages, resources and reads back', async () => {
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
  } finally {
    if (previous) process.env.GEMINI_API_KEY = previous;
  }
});
