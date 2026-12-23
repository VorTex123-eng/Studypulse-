import test from 'node:test';
import assert from 'node:assert';
import { buildPlan, nextDifficulty, gapClosure } from '../lib/plan.js';
import { explainLocal, questionLocal } from '../lib/content.js';

const base = { topic: 'Integration by Parts', style: 'worked-example', confidence: 3, energy: 3, sleep: 7, stress: 2, timeAvailable: 60 };
test('low energy shortens session and adds recovery', () => {
  const p = buildPlan({ ...base, energy: 1 });
  assert.ok(p.minutes <= 20); assert.equal(p.intensity, 'light'); assert.ok(p.recovery);
});
test('high stress dials intensity down, burnout elevated', () => {
  const p = buildPlan({ ...base, stress: 5 });
  assert.ok(p.minutes <= 25); assert.equal(p.burnoutRisk, 'elevated');
});
test('good energy/sleep/stress earns deep 40', () => {
  const p = buildPlan({ ...base, energy: 5, sleep: 8, stress: 1, timeAvailable: 90 });
  assert.equal(p.minutes, 40); assert.equal(p.intensity, 'deep'); assert.equal(p.recovery, null);
});
test('plan never exceeds available time', () => {
  assert.ok(buildPlan({ ...base, timeAvailable: 15 }).minutes <= 15);
});
test('low confidence starts foundations difficulty 1', () => {
  const p = buildPlan({ ...base, confidence: 1 });
  assert.equal(p.gapFocus, 'foundations'); assert.equal(p.difficultyStart, 1);
});
test('adaptive difficulty moves and clamps', () => {
  assert.equal(nextDifficulty(1, true), 2);
  assert.equal(nextDifficulty(3, true), 3);
  assert.equal(nextDifficulty(1, false), 1);
  assert.equal(nextDifficulty(3, false), 2);
});
test('gap closure math', () => {
  assert.equal(gapClosure(35, 100), 100);
  assert.equal(gapClosure(50, 75), 50);
  assert.equal(gapClosure(80, 60), 0);
});
test('local content exists for sample topics and styles', () => {
  assert.match(explainLocal('Integration by Parts', 'analogy'), /partner/);
  assert.equal(questionLocal('Logarithms', 1).answer, 1);
  assert.match(explainLocal('Thermodynamics', 'visual'), /Thermodynamics/);
});

import { freshState, progressSummary, computeStreak, makeRoomCode } from '../lib/state.js';
test('fresh state is truly empty: no profile, circle, resources or progress', () => {
  const s = freshState();
  assert.equal(s.profile, null);
  assert.equal(s.onboarded, false);
  assert.equal(s.circleCode, '');
  assert.equal(s.joined, false);
  assert.deepEqual(s.sessionsList, []);
  assert.deepEqual(s.resources, []);
  assert.equal(s.plan, null);
  assert.equal(progressSummary(s.sessionsList).sessions, 0);
  assert.equal(progressSummary(s.sessionsList).streak, 0);
});
test('progress counts actual completed sessions only', () => {
  const now = Date.now();
  const list = [
    { at: now - 86400000, minutes: 20, correct: 2, answered: 3 },
    { at: now, minutes: 25, correct: 3, answered: 3, score: 100 },
  ];
  const p = progressSummary(list);
  assert.equal(p.sessions, 2); assert.equal(p.minutes, 45);
  assert.equal(p.correct, 5); assert.equal(p.answered, 6);
  assert.equal(p.streak, 2);
  assert.equal(computeStreak([], new Date()), 0);
});
test('room codes are 6 unambiguous characters', () => {
  const code = makeRoomCode(() => 0.5);
  assert.equal(code.length, 6);
  assert.match(code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
});

import { materialStats, extractPdfStrings } from '../lib/material.js';
test('material stats count user words honestly', () => {
  assert.deepEqual(materialStats(''), { chars: 0, words: 0, lines: 0 });
  assert.equal(materialStats('past question one\npast question two').words, 6);
});
test('pdf string extraction reads text-based papers, ignores junk', () => {
  const pdf = 'BT (MTH 101 Past Question) Tj [(Integrate) 20 ( x sin x)] TJ ET';
  const text = extractPdfStrings(pdf);
  assert.match(text, /MTH 101 Past Question/);
  assert.match(text, /Integrate x sin x/);
  assert.equal(extractPdfStrings('no text operators here'), '');
});
