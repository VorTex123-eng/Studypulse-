import test from 'node:test';
import assert from 'node:assert';
import { buildPlan, nextDifficulty, gapClosure } from '../lib/plan.js';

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

import { materialStats } from '../lib/material.js';
test('material stats count user words honestly', () => {
  assert.deepEqual(materialStats(''), { chars: 0, words: 0, lines: 0 });
  assert.equal(materialStats('past question one\npast question two').words, 6);
});

import { buildDiagnosticReport, recommendedIntensity, diagnosticSignature } from '../lib/diagnostic.js';
test('diagnostic report marks submitted answers, weak topics and recommendation', () => {
  const questions = Array.from({ length: 10 }, (_, i) => ({
    q: `Q${i}`, options: ['a', 'b', 'c', 'd'], answer: 0, why: 'w', focus: i < 5 ? 'Isotopes' : 'Atomic radius',
  }));
  const answers = Object.fromEntries(questions.map((q, i) => [i, i < 7 ? 0 : 1]));
  const report = buildDiagnosticReport(questions, answers, { energy: 3, sleep: 7, stress: 2 });
  assert.equal(report.correct, 7);
  assert.equal(report.score, 70);
  assert.deepEqual(report.weakTopics, ['Atomic radius']);
  assert.equal(report.recommendation, 'standard');
  assert.equal(recommendedIntensity(90, { energy: 3, sleep: 7, stress: 2 }), 'deep');
  assert.equal(recommendedIntensity(90, { energy: 3, sleep: 7, stress: 5 }), 'gentle');
  assert.equal(recommendedIntensity(30, { energy: 5, sleep: 8, stress: 1 }), 'gentle');
});
test('plan follows diagnostic recommendation and student override wins', () => {
  const advised = buildPlan({ ...base, diagnosticScore: 30, recommendedIntensity: 'gentle' });
  assert.equal(advised.intensity, 'gentle');
  assert.equal(advised.difficultyStart, 1);
  const chosen = buildPlan({ ...base, diagnosticScore: 30, recommendedIntensity: 'gentle', intensityChoice: 'deep' });
  assert.equal(chosen.intensity, 'deep');
  assert.ok(chosen.why.some(w => w.includes('You chose deep')));
  const capped = buildPlan({ ...base, sleep: 4, stress: 5, diagnosticScore: 90, recommendedIntensity: 'deep', intensityChoice: 'deep', timeAvailable: 60 });
  assert.equal(capped.intensity, 'deep');
  assert.ok(capped.minutes <= 20);
  assert.ok(capped.why.some(w => w.includes('Capped at')));
  assert.notEqual(diagnosticSignature({ course: 'CHM101' }), diagnosticSignature({ course: 'MTH101' }));
});
