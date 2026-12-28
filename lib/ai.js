// Client side of the LLM phase. Material text leaves the device only
// when the student turned AI consent on, and only with the stored guest
// or account credential attached: /api/ai verifies that credential
// against Convex server-side before forwarding anything to Gemini.
// Consent on its own is never enough. Every failure stays empty and the
// UI labels it "AI unavailable" instead of pretending with preset
// content.

import { sessionFocus } from './focus.js';
import { storedCredential } from './backend.js';

export const AI_MATERIAL_LIMIT = 24000;
export const AI_MIN_MATERIAL = 120;

export function aiReady(s) {
  return Boolean(s?.aiConsent) && String(s?.materialText || '').trim().length >= AI_MIN_MATERIAL;
}
export function aiBlockedReason(s) {
  if (!s?.aiConsent) return 'AI is off. Turn on AI consent to use your material.';
  if (String(s?.materialText || '').trim().length < AI_MIN_MATERIAL) {
    return 'Add more material first. AI answers only from what you provide.';
  }
  return '';
}

// Bounded excerpt: start, middle and end, so long notes still ground
// questions beyond the first page without sending the whole file.
export function materialExcerpt(text = '', limit = AI_MATERIAL_LIMIT) {
  const clean = String(text || '').trim();
  if (clean.length <= limit) return clean;
  const head = Math.floor(limit * 0.5);
  const mid = Math.floor(limit * 0.25);
  const tail = limit - head - mid - 56;
  const midStart = Math.floor(clean.length / 2 - mid / 2);
  return [
    clean.slice(0, head),
    '\n[...material continues...]\n',
    clean.slice(midStart, midStart + mid),
    '\n[...material continues...]\n',
    clean.slice(-tail),
  ].join('');
}

const STOP = new Set('the and for with that this from what why how when where which explain please student material question part exact'.split(' '));
export function materialExcerptForQuestion(text = '', question = '', limit = 14000) {
  const clean = String(text || '').trim();
  if (clean.length <= limit) return clean;
  const terms = [...new Set(String(question).toLowerCase().match(/[a-z0-9]{3,}/g) || [])].filter(t => !STOP.has(t)).slice(0, 40);
  if (!terms.length) return materialExcerpt(clean, limit);
  const size = 1800, step = 1200, chunks = [];
  for (let i = 0; i < clean.length; i += step) {
    const chunk = clean.slice(i, i + size);
    const lower = chunk.toLowerCase();
    const score = terms.reduce((n, t) => n + (lower.includes(t) ? 1 : 0), 0);
    chunks.push({ i, chunk, score });
    if (i + size >= clean.length) break;
  }
  const picked = [{ i: 0, chunk: clean.slice(0, 2200), score: 999 }];
  for (const c of [...chunks].sort((a,b) => b.score - a.score || a.i - b.i)) {
    if (picked.some(p => Math.abs(p.i - c.i) < step)) continue;
    picked.push(c);
    if (picked.reduce((n,p) => n + p.chunk.length, 0) >= limit) break;
  }
  return picked.sort((a,b) => a.i - b.i).map(p => p.chunk).join('\n[...relevant material continues...]\n').slice(0, limit);
}

export async function requestAi(task, s, extra = {}, fetchImpl = fetch, credential = storedCredential()) {
  if (s?.aiConsent !== true) {
    return { ok: false, reason: 'AI consent is off', code: 'consent-required' };
  }
  if (!credential) {
    return { ok: false, reason: 'Sign in or continue as a guest to use AI', code: 'auth-required' };
  }
  if (task === 'explain'
    && Object.prototype.hasOwnProperty.call(extra, 'stuckQuestion')
    && String(extra.stuckQuestion || '').trim().length < 3) {
    return { ok: false, reason: 'Type the exact part you are stuck on first', code: 'invalid-question' };
  }
  // Fields are whitelisted per task. `extra` can never override consent,
  // the credential or the material, and reflection/pitfalls never carry
  // material text: reflection sends only the reflection, pitfalls only
  // the board titles.
  const needsMaterial = ['diagnostic', 'explain', 'practice'].includes(task);
  const payload = {
    task,
    consent: true,
    credential,
    course: s?.course || '',
    topic: extra.topic ?? '',
    style: s?.style || 'worked-example',
    confidence: s?.confidence, energy: s?.energy, stress: s?.stress,
    minutes: s?.plan?.minutes || s?.timeAvailable || 25,
    ...(needsMaterial ? {
      material: extra.stuckQuestion
        ? materialExcerptForQuestion(s?.materialText || '', extra.stuckQuestion)
        : materialExcerpt(s?.materialText || ''),
    } : {}),
    ...(['explain', 'practice'].includes(task) ? sessionFocus(s) : {}),
    ...(task === 'explain' && extra.stuckQuestion ? { stuckQuestion: extra.stuckQuestion } : {}),
    ...(task === 'practice' ? {
      difficulty: extra.difficulty,
      exclude: Array.isArray(extra.exclude) ? extra.exclude : [],
    } : {}),
    ...(task === 'reflection' ? {
      reflection: extra.reflection ?? s?.reflection ?? '',
      fuzzy: extra.fuzzy ?? s?.fuzzy ?? '',
      score: extra.score ?? null,
    } : {}),
    ...(task === 'pitfalls' ? {
      resources: Array.isArray(extra.resources) ? extra.resources : [],
    } : {}),
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 70000);
  try {
    const r = await fetchImpl('/api/ai', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await r.json().catch(() => null);
    if (data?.mode === 'gemini') return { ok: true, data };
    return { ok: false, reason: data?.reason || 'AI unavailable', code: data?.code || 'provider-unavailable', status: r.status };
  } catch (e) {
    return { ok: false, reason: e?.name === 'AbortError' ? 'AI timed out' : 'AI unavailable', code: e?.name === 'AbortError' ? 'provider-timeout' : 'provider-unavailable' };
  } finally {
    clearTimeout(timer);
  }
}

// No preset questions or explanations. Diagnostic, explain and practice
// come only from the student's own material through AI, or stay empty.
export function localReflection(s, score = null) {
  const fuzzy = String(s?.fuzzy || '').trim();
  const reflection = String(s?.reflection || '').trim();
  return {
    analysis: reflection
      ? `You saved one clear line to remember${score != null ? ` and scored ${score}% in practice` : ''}. ${fuzzy ? 'The fuzzy point you named is the honest next target.' : 'No fuzzy point named yet, so test yourself closed book next time.'}`
      : 'No reflection saved yet. One line in your own words is enough to make the next session smarter.',
    nextFocus: fuzzy || 'Closed-book recall of the main rule',
    encouragement: 'Finished a session. Back again tomorrow.',
  };
}
export function localPitfalls(resources = []) {
  const seen = new Set();
  const out = [];
  for (const r of resources) {
    if (!['pitfall', 'stuck'].includes(r.kind)) continue;
    const title = String(r.title || '').replace(/^Stuck:\s*/i, '').trim();
    const key = title.toLowerCase();
    if (title && !seen.has(key)) { seen.add(key); out.push(title); }
    if (out.length >= 5) break;
  }
  return out;
}
