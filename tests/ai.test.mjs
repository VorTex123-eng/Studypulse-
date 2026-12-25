import test from 'node:test';
import assert from 'node:assert/strict';
import aiHandler, {
  validateAiRequest, validateAiOutput, buildPrompt, modelChain,
  STUDYPULSE_DNA, _resetRateLimitForTests, parseGeminiJson,
} from '../api/ai.js';
import {
  aiReady, materialExcerpt, materialExcerptForQuestion, requestAi,
  localReflection, localPitfalls,
} from '../lib/ai.js';
import { sessionFocus, focusLabel } from '../lib/focus.js';

const MATERIAL = 'Integration by parts: choose u so it simplifies when differentiated. '
  + 'For x times e to the x, u equals x and dv equals e to the x dx. '
  + 'The common trap is choosing u as the exponential, which never simplifies. '
  + 'LIATE order helps: logarithmic, inverse, algebraic, trigonometric, exponential.';

function mockRes() {
  return {
    statusCode: 200, body: null, headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) {
      this.statusCode = code;
      return { json: (data) => { this.body = data; } };
    },
  };
}
function geminiReply(payload) {
  return {
    ok: true, status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }),
  };
}
async function withEnv(env, fn) {
  const saved = {};
  for (const k of Object.keys(env)) { saved[k] = process.env[k]; if (env[k] == null) delete process.env[k]; else process.env[k] = env[k]; }
  const savedFetch = globalThis.fetch;
  try { return await fn(); } finally {
    globalThis.fetch = savedFetch;
    for (const k of Object.keys(env)) { if (saved[k] == null) delete process.env[k]; else process.env[k] = saved[k]; }
    _resetRateLimitForTests();
  }
}

test('consent and material are required before any provider call', async () => {
  assert.equal(validateAiRequest({ task: 'explain', topic: 'Limits' }).code, 'consent-required');
  assert.equal(validateAiRequest({ task: 'explain', consent: true, material: 'short' }).code, 'insufficient-material');
  assert.equal(validateAiRequest({ task: 'nope', consent: true }).error, 'unknown task');
  assert.equal(validateAiRequest({ task: 'explain', consent: true, material: 'x'.repeat(24001) }).code, 'too-large');
  await withEnv({ GEMINI_API_KEY: 'test-key' }, async () => {
    let called = false;
    globalThis.fetch = async () => { called = true; return geminiReply({ text: 'hi' }); };
    const res = mockRes();
    await aiHandler({ method: 'POST', headers: {}, body: { task: 'explain', topic: 'Limits' } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.mode, 'local-fallback');
    assert.equal(called, false);
  });
});

test('no key returns honest local fallback', async () => {
  await withEnv({ GEMINI_API_KEY: null }, async () => {
    const res = mockRes();
    await aiHandler({ method: 'POST', headers: {}, body: { task: 'explain', consent: true, topic: 'Limits', material: MATERIAL } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.mode, 'local-fallback');
  });
});

test('mock provider: diagnostic questions validated, key sent as header not URL', async () => {
  await withEnv({ GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'model-a', GEMINI_FALLBACK_MODELS: 'model-b' }, async () => {
    let seenUrl = ''; let seenHeaders = {}; let seenBody = null;
    globalThis.fetch = async (url, opts) => {
      seenUrl = url; seenHeaders = opts.headers; seenBody = JSON.parse(opts.body);
      return geminiReply({
        insufficient: false,
        questions: Array.from({ length: 10 }, (_, i) => ({
          q: `Question ${i + 1}?`, options: ['a', 'b', 'c', 'd'], answer: 1, why: 'From the material.', focus: `Focus ${i + 1}`,
        })),
      });
    };
    const res = mockRes();
    await aiHandler({ method: 'POST', headers: {}, body: { task: 'diagnostic', consent: true, course: 'MTH 101', topic: 'Integration by Parts', material: MATERIAL } }, res);
    assert.equal(res.body.mode, 'gemini');
    assert.equal(res.body.model, 'model-a');
    assert.equal(res.body.questions.length, 10);
    assert.equal(res.body.questions[0].focus, 'Focus 1');
    assert.ok(!seenUrl.includes('test-key'));
    assert.equal(seenHeaders['x-goog-api-key'], 'test-key');
    assert.match(seenBody.systemInstruction.parts[0].text, /peer accountability/);
    assert.match(seenBody.contents[0].parts[0].text, /STUDENT MATERIAL/);
  });
});

test('fallback chain: first model fails, second answers', async () => {
  await withEnv({ GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'model-a', GEMINI_FALLBACK_MODELS: 'model-b' }, async () => {
    const tried = [];
    globalThis.fetch = async (url) => {
      tried.push(url);
      if (url.includes('model-a')) return { ok: false, status: 404, json: async () => ({}) };
      return geminiReply({ insufficient: false, text: 'Grounded explanation.', trap: 'Wrong u.' });
    };
    const res = mockRes();
    await aiHandler({ method: 'POST', headers: {}, body: { task: 'explain', consent: true, topic: 'Integration by Parts', material: MATERIAL } }, res);
    assert.equal(tried.length, 2);
    assert.equal(res.body.mode, 'gemini');
    assert.equal(res.body.model, 'model-b');
    assert.equal(res.body.text, 'Grounded explanation.');
  });
});

test('invalid provider output falls back instead of reaching the student', async () => {
  await withEnv({ GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'only-model', GEMINI_FALLBACK_MODELS: '' }, async () => {
    globalThis.fetch = async () => geminiReply({ question: { q: 'Bad?', options: ['a', 'a'], answer: 9 } });
    const res = mockRes();
    await aiHandler({ method: 'POST', headers: {}, body: { task: 'practice', consent: true, topic: 'Integration by Parts', material: MATERIAL } }, res);
    assert.equal(res.body.mode, 'local-fallback');
  });
});

test('insufficient material answer passes through honestly', async () => {
  await withEnv({ GEMINI_API_KEY: 'test-key' }, async () => {
    globalThis.fetch = async () => geminiReply({ insufficient: true, reason: 'Material has no worked example.' });
    const res = mockRes();
    await aiHandler({ method: 'POST', headers: {}, body: { task: 'explain', consent: true, topic: 'Integration by Parts', material: MATERIAL } }, res);
    assert.equal(res.body.mode, 'gemini');
    assert.equal(res.body.insufficient, true);
    assert.match(res.body.reason, /worked example/);
  });
});

test('rate limit returns 429 local fallback', async () => {
  await withEnv({ GEMINI_API_KEY: null }, async () => {
    let last = null;
    for (let i = 0; i < 61; i++) {
      last = mockRes();
      await aiHandler({ method: 'POST', headers: { 'x-forwarded-for': '1.2.3.4' }, body: { task: 'explain', consent: true, material: MATERIAL } }, last);
    }
    assert.equal(last.statusCode, 429);
    assert.equal(last.body.mode, 'local-fallback');
  });
});

test('DNA prompt grounds output and bans diagnosis', () => {
  assert.match(STUDYPULSE_DNA, /ONLY in the material/);
  assert.match(STUDYPULSE_DNA, /Never diagnose/);
  const prompt = buildPrompt(validateAiRequest({
    task: 'reflection', consent: true, reflection: 'LIATE finally clicked', fuzzy: 'signs',
  }));
  assert.match(prompt, /No medical or mental-health claims/);
  assert.deepEqual(modelChain({}), ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
  assert.deepEqual(modelChain({ GEMINI_MODEL: 'a', GEMINI_FALLBACK_MODELS: 'b, a, c' }), ['a', 'b', 'c']);
});

test('output validation rejects duplicate options and bad answers', () => {
  assert.equal(validateAiOutput('practice', { question: { q: 'Q', options: ['a', 'a', 'b', 'c'], answer: 0 } }), null);
  assert.equal(validateAiOutput('practice', { question: { q: 'Q', options: ['a', 'b', 'c', 'd'], answer: 7 } }), null);
  assert.ok(validateAiOutput('pitfalls', { pitfalls: ['Sign errors', ''] }).pitfalls.length === 1);
  const nine = Array.from({ length: 9 }, (_, i) => ({ q: `Q${i}`, options: ['a', 'b', 'c', 'd'], answer: 0, why: 'w', focus: 'F' }));
  assert.equal(validateAiOutput('diagnostic', { questions: nine }), null);
  const noFocus = [...nine, { q: 'Q9', options: ['a', 'b', 'c', 'd'], answer: 0, why: 'w' }];
  assert.equal(validateAiOutput('diagnostic', { questions: noFocus }).questions[9].focus, 'Material check');
  const twelve = Array.from({ length: 12 }, (_, i) => ({ q: `Q${i}`, options: ['a', 'b', 'c', 'd'], answer: 0, why: 'w', focus: 'F' }));
  assert.equal(validateAiOutput('diagnostic', { questions: twelve }).questions.length, 10);
  const dupes = [...twelve.slice(0, 10), twelve[0], twelve[1]];
  assert.equal(validateAiOutput('diagnostic', { questions: dupes }).questions.length, 10);
});

test('client: consent gate, excerpt bounds, fallback labelling data', async () => {
  assert.equal(aiReady({ aiConsent: false, materialText: MATERIAL }), false);
  assert.equal(aiReady({ aiConsent: true, materialText: MATERIAL }), true);
  const excerpt = materialExcerpt('x'.repeat(60000));
  assert.ok(excerpt.length <= 24000);
  assert.match(excerpt, /material continues/);
  let sent = null;
  const result = await requestAi('explain',
    { aiConsent: true, materialText: MATERIAL, course: 'MTH 101', style: 'analogy' },
    { topic: 'Integration by Parts' },
    async (url, opts) => { sent = JSON.parse(opts.body); return { json: async () => ({ mode: 'local-fallback', reason: 'no key' }) }; });
  assert.equal(result.ok, false);
  assert.equal(sent.consent, true);
  assert.ok(sent.material.length <= 24000);
  assert.match(localReflection({ reflection: 'Rule saved', fuzzy: 'signs' }, 50).nextFocus, /signs/);
  assert.deepEqual(
    localPitfalls([{ kind: 'pitfall', title: 'Wrong u' }, { kind: 'note', title: 'Skip' }, { kind: 'stuck', title: 'Stuck: signs' }]),
    ['Wrong u', 'signs'],
  );
});


test('weak topics and last fuzzy point feed session AI only', async () => {
  const state = {
    aiConsent: true, materialText: MATERIAL, course: 'CHM101', style: 'step-by-step',
    diagReport: { weakTopics: ['Atomic radius', 'Atomic radius', 'Ionisation energy'] },
    sessionsList: [{ fuzzy: 'older point' }, { fuzzy: 'why radius falls across a period' }],
  };
  assert.deepEqual(sessionFocus(state), {
    weakTopics: ['Atomic radius', 'Ionisation energy'],
    fuzzyPoint: 'why radius falls across a period',
  });
  assert.match(focusLabel(sessionFocus(state)), /Focusing on your weak parts/);

  const sent = [];
  for (const task of ['explain', 'practice', 'diagnostic']) {
    await requestAi(task, state, { topic: 'Atomic Theory' }, async (url, opts) => {
      sent.push(JSON.parse(opts.body));
      return { json: async () => ({ mode: 'local-fallback', reason: 'test' }) };
    });
  }
  assert.deepEqual(sent[0].weakTopics, ['Atomic radius', 'Ionisation energy']);
  assert.equal(sent[1].fuzzyPoint, 'why radius falls across a period');
  assert.equal(sent[2].weakTopics, undefined);

  const input = validateAiRequest({
    task: 'practice', consent: true, topic: 'Atomic Theory', material: MATERIAL,
    weakTopics: ['Atomic radius', 'Atomic radius', 'x'.repeat(100), 4, null, 'Ionisation energy', 'Extra'],
    fuzzyPoint: 'why radius falls across a period',
  });
  assert.equal(input.weakTopics.length, 5);
  assert.equal(input.weakTopics[1].length, 80);
  const prompt = buildPrompt(input);
  assert.match(prompt, /Weak parts from the diagnostic report: Atomic radius/);
  assert.match(prompt, /Last fuzzy point from the student: why radius falls/);
  assert.match(prompt, /Test one weak part or the last fuzzy point/);
  assert.match(prompt, /from the material only/);
});

test('stuck part explain is bounded and grounded in saved material', async () => {
  const input = validateAiRequest({
    task: 'explain', consent: true, topic: 'Atomic Theory', material: MATERIAL,
    style: 'analogy', weakTopics: ['Atomic radius'], fuzzyPoint: 'why radius falls',
    stuckQuestion: '  Why does radius fall across a period?  ' + 'x'.repeat(2000),
  });
  assert.equal(input.stuckQuestion.length, 1200);
  const prompt = buildPrompt(input);
  assert.match(prompt, /got stuck on this exact part or question/);
  assert.match(prompt, /Why does radius fall across a period/);
  assert.match(prompt, /from the material only, in analogy style/);
  assert.match(prompt, /Weak parts from the diagnostic report: Atomic radius/);
  assert.match(prompt, /Return insufficient only when the material lacks the core facts/);

  const state = {
    aiConsent: true, materialText: MATERIAL, course: 'CHM101', style: 'step-by-step',
    diagReport: { weakTopics: ['Atomic radius'] }, sessionsList: [{ fuzzy: 'why radius falls' }],
  };
  let sent = null;
  await requestAi('explain', state, { topic: 'Atomic Theory', stuckQuestion: 'Why does radius fall?' },
    async (url, opts) => { sent = JSON.parse(opts.body); return { json: async () => ({ mode: 'local-fallback' }) }; });
  assert.equal(sent.stuckQuestion, 'Why does radius fall?');
  assert.deepEqual(sent.weakTopics, ['Atomic radius']);
  assert.equal(sent.fuzzyPoint, 'why radius falls');
  assert.ok(sent.material.includes('Integration by parts'));
});



test('hard stuck question: relevant excerpt, tolerant JSON, compact retry', async () => {
  const longMaterial = ('Unrelated embroidery motifs and hoop notes. '.repeat(500))
    + 'Ionisation energy dips at group 3 because the p electron is shielded and higher in energy. '
    + 'Group 6 dips because paired p electrons repel. '.repeat(80);
  const excerpt = materialExcerptForQuestion(longMaterial, 'Why ionisation energy dips group 3 group 6 paired repulsion?');
  assert.ok(excerpt.length <= 14000);
  assert.match(excerpt, /paired p electrons repel/);
  assert.deepEqual(parseGeminiJson('```json\n{"text":"ok",}\n```'), { text: 'ok' });
  assert.deepEqual(parseGeminiJson('Here: {"explanation":"alias"} done'), { explanation: 'alias' });
  assert.equal(validateAiOutput('explain', { explanation: 'Alias works', commonMistake: 'Trap' }).text, 'Alias works');

  await withEnv({ GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'model-a', GEMINI_FALLBACK_MODELS: 'model-b' }, async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      if (calls < 3) return { ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"text":"truncated' }] } }] }) };
      return geminiReply({ insufficient: false, text: 'Hard answer in clear steps.', trap: 'Smooth rise assumption.' });
    };
    const res = mockRes();
    await aiHandler({ method: 'POST', headers: {}, body: {
      task: 'explain', consent: true, topic: 'Periodic trends', material: MATERIAL,
      stuckQuestion: 'Explain every connected reason for the dips and reconcile shielding, penetration and repulsion.',
    } }, res);
    assert.equal(calls, 3);
    assert.equal(res.body.mode, 'gemini');
    assert.match(res.body.text, /Hard answer/);
  });
});
