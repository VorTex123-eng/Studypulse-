// Client side of the LLM phase. Material text leaves the device only
// when the student turned AI consent on. Every failure returns a local
// fallback that the UI labels "AI unavailable" instead of pretending.
import { DIAGNOSTIC, explainLocal, questionLocal } from './content.js';

export const AI_MATERIAL_LIMIT = 24000;
export const AI_MIN_MATERIAL = 80;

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

export async function requestAi(task, s, extra = {}, fetchImpl = fetch) {
  const payload = {
    task,
    consent: s?.aiConsent === true,
    course: s?.course || '',
    topic: extra.topic ?? '',
    style: s?.style || 'worked-example',
    confidence: s?.confidence, energy: s?.energy, stress: s?.stress,
    minutes: s?.plan?.minutes || s?.timeAvailable || 25,
    material: ['diagnostic', 'explain', 'practice'].includes(task)
      ? materialExcerpt(s?.materialText || '')
      : '',
    ...extra,
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const r = await fetchImpl('/api/ai', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await r.json().catch(() => null);
    if (data?.mode === 'gemini') return { ok: true, data };
    return { ok: false, reason: data?.reason || 'AI unavailable' };
  } catch {
    return { ok: false, reason: 'AI unavailable' };
  } finally {
    clearTimeout(timer);
  }
}

// Deterministic local fallbacks, one per task. Honest and useful, and
// the UI labels them so nobody mistakes them for AI output.
export function localDiagnostic() {
  return DIAGNOSTIC.map(q => ({ ...q, options: [...q.options], why: '' }));
}
export function localExplain(topic, style) {
  return explainLocal(topic, style);
}
export function localPractice(topic, difficulty, exclude = []) {
  return questionLocal(topic, difficulty, exclude);
}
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
