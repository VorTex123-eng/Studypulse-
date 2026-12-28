import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import {
  buildPlan, gapClosure, normalizeCircleIntensity, normalizePlanIntensity,
  planForServer, planIntensityToCircle, circleIntensityToPlan,
} from '../lib/plan.js';
import { buildDiagnosticReport, diagnosticReportForServer, recommendedIntensity } from '../lib/diagnostic.js';
import { computeStreak, freshState, progressSummary, resolveCirclePersonalMinutes } from '../lib/state.js';
import { mergeServerState } from '../lib/mergeState.js';
import { usableQuestion, usableDiagnosticQuestions, diagnosticQuestionsForServer } from '../lib/questions.js';
import { capLocalState, saveLocalState, MAX_LOCAL_SESSIONS } from '../lib/localState.js';
import { guestDisplayName, isGuestDisplayName } from '../lib/account.js';
import { TEXT_LIMITS, clampText } from '../lib/limits.js';
import {
  enqueuePendingSync, failPendingSync, pendingSyncDue, readDeadLetterSync,
  readPendingSync, requeuePendingSync, syncBackoffMs, MAX_SYNC_ATTEMPTS,
} from '../lib/pendingSync.js';

const base = {
  topic: 'Periodicity', style: 'worked-example', confidence: 3,
  energy: 5, sleep: 8, stress: 1, timeAvailable: 60,
};

function fakeStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
  };
}

test('0% diagnostic can never recommend or choose deep', () => {
  assert.equal(recommendedIntensity(0, { energy: 5, sleep: 8, stress: 1 }), 'gentle');
  const plan = buildPlan({ ...base, diagnosticScore: 0, recommendedIntensity: 'deep' });
  assert.equal(plan.intensity, 'gentle');
  assert.equal(plan.recommendedIntensity, 'gentle');
  assert.equal(plan.difficultyStart, 1);
  const chosen = buildPlan({ ...base, diagnosticScore: 0, intensityChoice: 'deep' });
  assert.notEqual(chosen.intensity, 'deep');
  const report = buildDiagnosticReport(
    Array.from({ length: 10 }, (_, i) => ({ q: `Q${i}`, options: ['a', 'b'], answer: 0, focus: 'X' })),
    Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i, 1])),
    { energy: 5, sleep: 8, stress: 1 },
  );
  assert.equal(report.score, 0);
  assert.equal(report.recommendation, 'gentle');
  assert.equal(diagnosticReportForServer({ ...report, recommendation: 'deep' }, base).recommendation, 'gentle');
});

test('intensity vocabularies map and never leak light/steady into plan', () => {
  assert.equal(normalizePlanIntensity('light'), 'gentle');
  assert.equal(normalizePlanIntensity('steady'), 'standard');
  assert.equal(normalizeCircleIntensity('standard'), 'steady');
  assert.equal(normalizeCircleIntensity('light'), 'gentle');
  assert.equal(planIntensityToCircle('standard'), 'steady');
  assert.equal(circleIntensityToPlan('steady'), 'standard');
  assert.equal(buildPlan({ ...base, energy: 1 }).intensity, 'gentle');
});

test('planForServer sends exactly validator fields', () => {
  const plan = buildPlan({ ...base, diagnosticScore: 90 });
  const server = planForServer(plan);
  assert.deepEqual(Object.keys(server).sort(), [
    'burnoutRisk', 'difficultyStart', 'gapFocus', 'intensity', 'minutes',
    'recovery', 'style', 'topic', 'why',
  ]);
  assert.equal(server.diagnosticScore, undefined);
});

test('gap closure at 0 and 100', () => {
  assert.equal(gapClosure(0, 100), 100);
  assert.equal(gapClosure(0, 0), 0);
  assert.equal(gapClosure(0, 50), 50);
  assert.equal(gapClosure(100, 100), 100);
  assert.equal(gapClosure(100, 90), 0);
  assert.equal(gapClosure(null, 50), 0);
});

test('circle personal minutes: stored value wins over solo plan', () => {
  // Admin regression: setup 40 without minutesChosen, solo plan 10.
  assert.equal(resolveCirclePersonalMinutes({ minutes: 40 }, 10, 30), 40);
  assert.equal(resolveCirclePersonalMinutes({ minutes: 15, minutesChosen: true }, 20, 30), 15);
  assert.equal(resolveCirclePersonalMinutes({ minutes: null }, 10, 30), 10);
  assert.equal(resolveCirclePersonalMinutes({}, null, 30), 30);
  assert.equal(resolveCirclePersonalMinutes({}, null, null), 25);
});

test('forgiving streak aligns with circle definition', () => {
  const day = (offset) => {
    const d = new Date(2026, 11, 28, 12);
    d.setDate(d.getDate() - offset);
    return { at: d.getTime(), minutes: 10 };
  };
  const today = new Date(2026, 11, 28, 12);
  assert.equal(computeStreak([day(0), day(2), day(3)], today), 3);
  assert.equal(computeStreak([day(1), day(2)], today), 2);
  assert.equal(computeStreak([day(2)], today), 0);
  assert.equal(computeStreak([day(0), day(3)], today), 1);
});

test('progress latest by time and server totals beyond local cap', () => {
  const summary = progressSummary(
    [{ id: 'a', at: 3000, minutes: 5 }, { id: 'b', at: 1000, minutes: 5 }],
    { totalSessions: 250, totalMinutes: 5000, totalCorrect: 900, totalAnswered: 1000 },
  );
  assert.equal(summary.latest.id, 'a');
  assert.equal(summary.sessions, 250);
  assert.equal(summary.minutes, 5000);
});

test('merge keeps unsaved local edits and restores all circles', () => {
  const prev = {
    ...freshState(),
    profile: { name: 'Ada', email: 'ada@example.com', account: true },
    course: 'CHM101', topic: 'New local topic', materialText: 'local notes',
    diagnosticSavedAt: 1000,
    diagnosticSavedSignature: 'stale-signature',
    sessionsList: [{ id: 's1', at: 10, minutes: 5 }],
  };
  const merged = mergeServerState(prev, {
    user: { name: 'Ada', email: 'ada@example.com', account: true },
    diagnostic: {
      course: 'CHM101', topic: 'Old server topic', customTopic: '', style: 'analogy',
      confidence: 3, energy: 3, sleep: 7, stress: 2, timeAvailable: 30, calendar: '',
      answers: {}, savedAt: 999999,
    },
    materials: [{ text: 'server notes', name: 'old', source: 'paste', updatedAt: 999999 }],
    sessions: [{ id: 's2', at: 20, minutes: 5 }],
    circles: [
      { code: 'AAAA11', name: 'One', course: 'CHM101', topic: 'A', capacity: 12, isAdmin: true, personal: { minutes: 40, intensity: 'standard' } },
      { code: 'BBBB22', name: 'Two', course: 'MTH101', topic: 'B', capacity: 8, personal: { minutes: 15, intensity: 'gentle' } },
    ],
    progress: { totalSessions: 2, totalMinutes: 10, totalCorrect: 1, totalAnswered: 2 },
  });
  assert.equal(merged.topic, 'New local topic');
  assert.equal(merged.materialText, 'local notes');
  assert.equal(merged.sessionsList.length, 2);
  assert.deepEqual(merged.circles.map(c => c.code), ['AAAA11', 'BBBB22']);
  assert.equal(merged.circleCode, 'AAAA11');
  assert.equal(merged.circlePersonal.minutes, 40);
  assert.equal(merged.circlePersonal.intensity, 'steady');
});

test('empty AI questions are rejected for retry UI', () => {
  assert.equal(usableQuestion(null), null);
  assert.equal(usableQuestion({ q: '', options: [], answer: 0 }), null);
  assert.equal(usableQuestion({ q: 'Q?', options: ['only'], answer: 0 }), null);
  assert.equal(usableQuestion({ q: 'Q?', options: ['a', 'b'], answer: 5 }), null);
  assert.ok(usableQuestion({ q: 'Q?', options: ['a', 'b'], answer: 1, extra: 'x' }));
  const ten = Array.from({ length: 10 }, (_, i) => ({
    q: `Q${i}`, options: ['a', 'b'], answer: 0, why: 'w', focus: 'F', junk: true,
  }));
  assert.equal(usableDiagnosticQuestions(ten).length, 10);
  assert.equal(diagnosticQuestionsForServer(ten)[0].junk, undefined);
  assert.equal(usableDiagnosticQuestions([...ten.slice(0, 9), { q: '', options: [], answer: 0 }]), null);
});

test('pending sync attempts, backoff and dead letter', () => {
  const storage = fakeStorage();
  enqueuePendingSync({ id: 'session:s1', path: 'study:completeSession', args: {} }, storage, 1000);
  assert.equal(pendingSyncDue(readPendingSync(storage)[0], 1000), true);
  let result = failPendingSync('session:s1', new Error('offline'), storage, 1000);
  assert.equal(result.items[0].attempts, 1);
  assert.equal(result.items[0].nextAttemptAt, 1000 + syncBackoffMs(1));
  assert.equal(pendingSyncDue(result.items[0], 1000), false);
  for (let i = 2; i <= MAX_SYNC_ATTEMPTS; i += 1) {
    result = failPendingSync('session:s1', new Error('offline'), storage, 1000 + i);
  }
  assert.ok(result.deadLettered);
  assert.equal(readPendingSync(storage).length, 0);
  assert.equal(readDeadLetterSync(storage).length, 1);
  const requeued = requeuePendingSync(storage, 5000);
  assert.equal(requeued.length, 1);
  assert.equal(requeued[0].attempts, 0);
  assert.equal(readDeadLetterSync(storage).length, 0);
});

test('local state caps sessions and quota prune retries', () => {
  const many = {
    ...freshState(),
    sessionsList: Array.from({ length: MAX_LOCAL_SESSIONS + 50 }, (_, i) => ({ id: `s${i}`, at: i })),
  };
  assert.equal(capLocalState(many).sessionsList.length, MAX_LOCAL_SESSIONS);
  let calls = 0;
  const quotaStorage = {
    setItem: () => { calls += 1; if (calls === 1) throw new Error('QuotaExceeded'); },
  };
  const saved = saveLocalState(quotaStorage, 'k', many);
  assert.equal(saved.ok, true);
  assert.equal(saved.pruned, true);
  assert.ok(saved.state.sessionsList.length <= 50);
  const malformed = capLocalState({ sessionsList: 'nope', resources: [null, { title: 'x' }], diagAnswers: [] });
  assert.deepEqual(malformed.sessionsList, []);
  assert.equal(malformed.resources.length, 1);
  assert.deepEqual(malformed.diagAnswers, {});
});

test('guest names are unique-looking and clear', () => {
  const a = guestDisplayName('guest_aaaaaaaaaaaa');
  const b = guestDisplayName('guest_bbbbbbbbbbbb');
  assert.match(a, /^Guest [A-Z0-9]{4}$/);
  assert.notEqual(a, b);
  assert.equal(guestDisplayName('guest_aaaaaaaaaaaa'), a);
  assert.ok(isGuestDisplayName(a));
  assert.ok(isGuestDisplayName('Guest student'));
  assert.ok(!isGuestDisplayName('Ada'));
});

test('text limits mirror server caps', () => {
  assert.equal(TEXT_LIMITS.course, 80);
  assert.equal(TEXT_LIMITS.topic, 100);
  assert.equal(TEXT_LIMITS.message, 500);
  assert.equal(TEXT_LIMITS.checkin, 180);
  assert.equal(clampText('x'.repeat(300), TEXT_LIMITS.checkin).length, 180);
});

test('frontend wiring: reflection clear, end saves, honest report/block', () => {
  const app = readFileSync(new URL('../components/StudyPulseApp.js', import.meta.url), 'utf8');
  const circle = readFileSync(new URL('../components/sections/CirclePage.js', import.meta.url), 'utf8');
  assert.match(app, /reflection: '', fuzzy: '', reflectionAnalysis: null/);
  assert.match(app, /endCircleSessionForEveryone/);
  assert.match(app, /save your progress first, then end for everyone/i);
  assert.match(app, /Your progress was saved to Progress first/);
  assert.match(circle, /Report saved for review\. The admin was not notified/);
  assert.doesNotMatch(circle, /Report sent\./);
  assert.match(circle, /Unblock member/);
  assert.match(circle, /Your circles/);
  assert.doesNotMatch(app, /temporary sync/i);
  assert.doesNotMatch(app, /\/api\/circle/);
});
