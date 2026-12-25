// Standalone Vercel Function for the static HTML export.
// Server-only Gemini route. GEMINI_API_KEY never reaches the browser.
// Tasks: diagnostic, explain, practice, reflection, pitfalls.
// Material text is accepted only with explicit consent from the client.
// Without a key, on provider failure, or on invalid output, the client
// uses deterministic local content and labels it "AI unavailable".

const TASKS = ['diagnostic', 'explain', 'practice', 'reflection', 'pitfalls'];
const STYLES = ['worked-example', 'analogy', 'step-by-step', 'visual'];
const MAX_MATERIAL = 24000;
const MAX_TEXT = 1200;
const TIMEOUT_MS = 16000;
export const MIN_MATERIAL = 120;

// Best-effort per-instance rate limit. Serverless instances are not
// shared, so this slows abuse rather than guaranteeing a hard cap.
const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const hits = new Map();
export function _resetRateLimitForTests() { hits.clear(); }
function rateLimited(ip, now = Date.now()) {
  const list = (hits.get(ip) || []).filter(t => now - t < RATE_WINDOW_MS);
  if (list.length >= RATE_LIMIT) { hits.set(ip, list); return true; }
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return false;
}

export const STUDYPULSE_DNA = [
  'You are the StudyPulse study coach.',
  'StudyPulse is adaptive learning plus peer accountability: students bring their own course material, study in short realistic sessions with a circle, and follow explain, then practice, then reflect.',
  'Ground every answer ONLY in the material or text the student provided in this request. Never invent facts, formulas, examples or questions from outside it.',
  'If the provided material does not contain enough to answer well, return insufficient as true and say plainly what is missing. Do not fill gaps from general knowledge.',
  'Adapt to the student state given (energy, stress, confidence, time) by keeping the work realistic and short. Never diagnose health or mental-health conditions. Recovery suggestions stay general, like rest, water or a walk.',
  'Plain, warm, short sentences. No hype. Plain text inside string fields, no markdown headings.',
  'Return only the JSON shape requested. No extra keys.',
].join(' ');

function bodyOf(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return null; }
  }
  return req.body;
}
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const clampInt = (v, lo, hi, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

export function validateAiRequest(body) {
  if (!body || typeof body !== 'object') return { error: 'invalid body' };
  const task = body.task || 'explain';
  if (!TASKS.includes(task)) return { error: 'unknown task' };
  if (body.consent !== true) return { error: 'consent required', code: 'consent-required' };
  const material = str(body.material, MAX_MATERIAL + 1);
  if (material.length > MAX_MATERIAL) return { error: 'material too large', code: 'too-large' };
  const needsMaterial = ['diagnostic', 'explain', 'practice'].includes(task);
  if (needsMaterial && material.length < MIN_MATERIAL) {
    return { error: 'material too short to ground AI output', code: 'insufficient-material' };
  }
  const resources = Array.isArray(body.resources)
    ? body.resources.slice(0, 30).map(r => ({
        kind: str(r?.kind, 30), title: str(r?.title, 300), topic: str(r?.topic, 120),
      })).filter(r => r.title)
    : [];
  if (task === 'pitfalls' && !resources.length) return { error: 'no board items provided', code: 'insufficient-material' };
  const reflection = str(body.reflection, MAX_TEXT);
  const fuzzy = str(body.fuzzy, MAX_TEXT);
  const weakTopics = [...new Set(
    (Array.isArray(body.weakTopics) ? body.weakTopics : [])
      .map(x => str(x, 80)).filter(Boolean),
  )].slice(0, 5);
  const fuzzyPoint = str(body.fuzzyPoint, 300);
  const stuckQuestion = str(body.stuckQuestion, MAX_TEXT);
  if (task === 'reflection' && !reflection && !fuzzy) return { error: 'nothing to analyse', code: 'insufficient-material' };
  return {
    task,
    course: str(body.course, 120),
    topic: str(body.topic, 160),
    style: STYLES.includes(body.style) ? body.style : 'worked-example',
    difficulty: clampInt(body.difficulty, 1, 3, 1),
    confidence: clampInt(body.confidence, 1, 5, 3),
    energy: clampInt(body.energy, 1, 5, 3),
    stress: clampInt(body.stress, 1, 5, 3),
    minutes: clampInt(body.minutes, 5, 180, 25),
    exclude: Array.isArray(body.exclude) ? body.exclude.slice(0, 20).map(q => str(q, 300)) : [],
    material, resources, reflection, fuzzy, weakTopics, fuzzyPoint, stuckQuestion,
    score: body.score == null ? null : clampInt(body.score, 0, 100, null),
  };
}

const SHAPES = {
  diagnostic: '{"insufficient":false,"questions":[{"q":"question","options":["a","b","c","d"],"answer":0,"why":"one line","focus":"short topic this question tests"}]} exactly 10 questions, 4 options each, answer is the index of the correct option, focus names the part of the material tested',
  explain: '{"insufficient":false,"text":"clear explanation under 260 words, short steps separated by line breaks","trap":"common mistake from the material, one line"}',
  practice: '{"insufficient":false,"question":{"q":"question","options":["a","b","c","d"],"answer":0,"why":"one line"}} 4 options, answer is the index of the correct option',
  reflection: '{"insufficient":false,"analysis":"two short sentences on what the reflection shows","nextFocus":"one concrete next focus, under 12 words","encouragement":"one calm line for the circle check-in"}',
  pitfalls: '{"insufficient":false,"pitfalls":["pitfall one","pitfall two","pitfall three"]} at most 5, each under 18 words, only from the board items given',
};

export function buildPrompt(input) {
  const focus = ['explain', 'practice'].includes(input.task)
    ? [
        input.weakTopics?.length && `Weak parts from the diagnostic report: ${input.weakTopics.join(', ')}.`,
        input.fuzzyPoint && `Last fuzzy point from the student: ${input.fuzzyPoint}.`,
      ].filter(Boolean).join('\n')
    : '';
  const context = [
    input.course && `Course: ${input.course}`,
    input.topic && `Topic: ${input.topic}`,
    focus,
    `Student state: confidence ${input.confidence}/5, energy ${input.energy}/5, stress ${input.stress}/5, session ${input.minutes} minutes.`,
  ].filter(Boolean).join('\n');
  const jobs = {
    diagnostic: 'Write a 10-question diagnostic knowledge check from the material only. Cover different parts of the material. Questions test understanding, not copying lines. Difficulty rises across the 10. Each question needs a short focus naming the part tested, so weak topics can be reported.',
    explain: input.stuckQuestion
      ? `The student is reading their material and got stuck on this exact part or question: "${input.stuckQuestion}". Explain that exact stuck part from the material only, in ${input.style} style. Hard or multi-part is not a reason to refuse: break it into the causal or solving steps the material supports, answer the main chain first, and name any small missing piece inside the explanation. Use the weak parts and last fuzzy point named above only as context when they help. One concrete example taken from the material. Keep it under 260 words. End with the trap students fall into, only if the material supports it. Return insufficient only when the material lacks the core facts needed, not merely because the question is hard or asks for several connected points.`
      : `Explain the topic from the material only, in ${input.style} style. Start with the weak parts and last fuzzy point named above when the material covers them. One concrete example taken from the material. End with the trap students fall into, only if the material supports it.`,
    practice: `Write one practice question at difficulty ${input.difficulty} of 3, from the material only. Test one weak part or the last fuzzy point named above when the material covers it.${input.exclude.length ? ` Do not repeat these questions: ${input.exclude.join(' | ')}` : ''}`,
    reflection: `Analyse this student reflection after a session${input.score != null ? ` where practice score was ${input.score}%` : ''}. Reflection: "${input.reflection}" Still fuzzy: "${input.fuzzy}". Name what is solid, what to fix next, and one calm encouragement they could share with their circle. No medical or mental-health claims.`,
    pitfalls: `Summarise the common mistakes from these circle board items only. Merge duplicates. Board items:\n${input.resources.map(r => `- [${r.kind}] ${r.title}${r.topic ? ` (${r.topic})` : ''}`).join('\n')}`,
  };
  const materialBlock = input.material
    ? `\n\nSTUDENT MATERIAL (the only source you may use):\n"""\n${input.material}\n"""`
    : '';
  return `${context}\n\n${jobs[input.task]}${materialBlock}\n\nReturn JSON exactly in this shape: ${SHAPES[input.task]}. If the material or text is not enough, return {"insufficient":true,"reason":"what is missing, one line"}.`;
}

function cleanQuestion(q) {
  if (!q || typeof q.q !== 'string' || !Array.isArray(q.options)) return null;
  const options = q.options.slice(0, 4).map(o => str(o, 220)).filter(Boolean);
  if (options.length !== 4 || new Set(options).size !== 4) return null;
  const answer = Number(q.answer);
  if (!Number.isInteger(answer) || answer < 0 || answer > 3) return null;
  return { q: str(q.q, 500), options, answer, why: str(q.why, 400), focus: str(q.focus, 80) };
}

export function validateAiOutput(task, data) {
  if (!data || typeof data !== 'object') return null;
  if (data.insufficient === true || data.insufficient === 'true') {
    return { insufficient: true, reason: str(data.reason, 240) || 'Your material does not cover this yet.' };
  }
  if (task === 'diagnostic') {
    const questions = (Array.isArray(data.questions) ? data.questions : []).map(cleanQuestion).filter(Boolean);
    const unique = [...new Map(questions.map(q => [q.q.trim().toLowerCase(), q])).values()];
    if (unique.length < 10) return null;
    // Repair a missing focus from the topic instead of dropping a good set.
    const repaired = unique.slice(0, 10).map(q => ({ ...q, focus: q.focus || 'Material check' }));
    return { questions: repaired };
  }
  if (task === 'explain') {
    const text = str(data.text || data.explanation || data.answer || data.content, 2600);
    return text ? { text, trap: str(data.trap || data.commonMistake || data.watchOut, 300) } : null;
  }
  if (task === 'practice') {
    const question = cleanQuestion(data.question);
    return question ? { question } : null;
  }
  if (task === 'reflection') {
    const analysis = str(data.analysis, 700);
    return analysis ? {
      analysis,
      nextFocus: str(data.nextFocus, 160),
      encouragement: str(data.encouragement, 240),
    } : null;
  }
  if (task === 'pitfalls') {
    const pitfalls = (Array.isArray(data.pitfalls) ? data.pitfalls : [])
      .map(p => str(p, 220)).filter(Boolean).slice(0, 5);
    return pitfalls.length ? { pitfalls } : null;
  }
  return null;
}

export function modelChain(env = process.env) {
  const primary = str(env.GEMINI_MODEL, 80);
  const fallbacks = String(env.GEMINI_FALLBACK_MODELS || '')
    .split(',').map(m => m.trim()).filter(Boolean);
  const chain = [primary, ...fallbacks].filter(Boolean);
  return chain.length ? [...new Set(chain)] : ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
}

export function parseGeminiJson(text) {
  const raw = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  const candidate = raw.slice(start, end + 1);
  for (const attempt of [candidate, candidate.replace(/,\s*([}\]])/g, '$1')]) {
    try { return JSON.parse(attempt); } catch {}
  }
  return null;
}

async function callGemini(model, key, prompt, fetchImpl, task = '') {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const r = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: STUDYPULSE_DNA }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: task === 'diagnostic' ? 3600 : task === 'explain' ? 2600 : 1400,
            responseMimeType: 'application/json',
          },
        }),
      },
    );
    if (!r.ok) return { ok: false, reason: `Gemini ${r.status}`, code: r.status === 429 ? 'provider-rate-limited' : 'provider-unavailable', status: r.status };
    const data = await r.json();
    const candidate = data?.candidates?.[0];
    const text = candidate?.content?.parts?.map(p => p.text || '').join('') || '';
    if (!text) return { ok: false, reason: candidate?.finishReason ? `empty Gemini response (${candidate.finishReason})` : 'empty Gemini response', code: 'invalid-output' };
    const parsed = parseGeminiJson(text);
    return parsed ? { ok: true, data: parsed } : { ok: false, reason: 'invalid Gemini JSON', code: 'invalid-output' };
  } catch (e) {
    return { ok: false, reason: e?.name === 'AbortError' ? 'Gemini timed out' : 'Gemini unreachable', code: e?.name === 'AbortError' ? 'provider-timeout' : 'provider-unavailable' };
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader?.('Allow', 'POST');
    return res.status(405).json({ error: 'method not allowed' });
  }
  const ip = String(req.headers?.['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  if (rateLimited(ip)) {
    return res.status(429).json({ mode: 'local-fallback', reason: 'rate limited, try again later', code: 'rate-limited' });
  }
  const input = validateAiRequest(bodyOf(req));
  if (input.error) {
    const status = input.code === 'too-large' ? 413 : 400;
    return res.status(status).json({ mode: 'local-fallback', reason: input.error, code: input.code || 'invalid' });
  }
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(200).json({ mode: 'local-fallback', reason: 'GEMINI_API_KEY not configured' });
  const prompt = buildPrompt(input);
  const models = modelChain();
  const attempts = models.map(model => ({ model, prompt }));
  // One compact retry rescues hard questions that timed out, hit the
  // output cap, or returned malformed JSON on the full prompt.
  if (input.task === 'explain') {
    const compactInput = { ...input, material: input.material.slice(0, 9000) };
    attempts.push({ model: models[0], prompt: `${buildPrompt(compactInput)}\n\nRetry instruction: answer in under 220 words. Return valid JSON only.` });
  }
  let lastReason = 'Gemini unavailable';
  let lastCode = 'provider-unavailable';
  for (const attempt of attempts) {
    const result = await callGemini(attempt.model, key, attempt.prompt, fetch, input.task);
    if (!result.ok) { lastReason = result.reason; lastCode = result.code || lastCode; continue; }
    const output = validateAiOutput(input.task, result.data);
    if (!output) { lastReason = 'Gemini output did not match the expected shape'; lastCode = 'invalid-output'; continue; }
    return res.status(200).json({ mode: 'gemini', model: attempt.model, task: input.task, ...output });
  }
  return res.status(200).json({ mode: 'local-fallback', reason: lastReason, code: lastCode });
}
