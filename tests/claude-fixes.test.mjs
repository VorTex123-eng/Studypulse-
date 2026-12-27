import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { isSameDiagnostic } from '../lib/diagnostic.js';
import {
  cleanJoinCode, clearPendingJoin, enqueuePendingSync, readPendingJoin,
  readPendingSync, rememberPendingJoin, removePendingSync,
} from '../lib/pendingSync.js';
import { freshState, FUZZY_LIMIT, REFLECTION_LIMIT, clampReflection } from '../lib/state.js';
import { clearGuestIdentity, peekGuestIdentity } from '../lib/backend.js';

function fakeStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
  };
}

test('same diagnostic merge keeps report, different answers do not', () => {
  const local = { course: 'CHM101', topic: 'Periodicity', diagAnswers: { 0: 1, 1: 2 } };
  assert.equal(isSameDiagnostic(local, { course: 'CHM101', topic: 'Periodicity', answers: { 0: 1, 1: 2 } }), true);
  assert.equal(isSameDiagnostic(local, { course: 'CHM101', topic: 'Periodicity', answers: { 0: 0, 1: 2 } }), false);
  assert.equal(isSameDiagnostic(local, { course: 'CHM101', topic: 'Bonding', answers: { 0: 1, 1: 2 } }), false);
  assert.equal(isSameDiagnostic(local, null), false);
});

test('pending join code survives sign-in redirect storage', () => {
  const storage = fakeStorage();
  assert.equal(cleanJoinCode(' ab-c234 '), 'ABC234');
  rememberPendingJoin('abc234', storage);
  assert.equal(readPendingJoin(storage), 'ABC234');
  clearPendingJoin(storage);
  assert.equal(readPendingJoin(storage), '');
  rememberPendingJoin('short', storage);
  assert.equal(readPendingJoin(storage), '');
});

test('pending sync queue dedupes by record and removes after success', () => {
  const storage = fakeStorage();
  enqueuePendingSync({ id: 'diagnostic', path: 'study:saveDiagnostic', args: { course: 'A' } }, storage);
  enqueuePendingSync({ id: 'diagnostic', path: 'study:saveDiagnostic', args: { course: 'B' } }, storage);
  enqueuePendingSync({ id: 'session:s1', path: 'study:completeSession', args: { clientSessionId: 's1' } }, storage);
  let items = readPendingSync(storage);
  assert.equal(items.length, 2);
  assert.equal(items.find(i => i.id === 'diagnostic').args.course, 'B');
  removePendingSync('diagnostic', storage);
  items = readPendingSync(storage);
  assert.deepEqual(items.map(i => i.id), ['session:s1']);
});

test('reflection limits match server caps and clamp', () => {
  assert.equal(FUZZY_LIMIT, 500);
  assert.equal(REFLECTION_LIMIT, 1000);
  assert.equal(clampReflection('x'.repeat(1500), REFLECTION_LIMIT).length, 1000);
});

test('circle time is unchosen by default so it follows the plan', () => {
  const state = freshState();
  assert.equal(state.circlePersonal.minutes, null);
  assert.equal(state.circlePersonal.minutesChosen, false);
});

test('guest identity peek does not create, clear removes', () => {
  const storage = fakeStorage();
  assert.equal(peekGuestIdentity(storage), null);
  storage.setItem('studypulse-guest-identity-v1', JSON.stringify({ guestId: 'g1', guestToken: 't' }));
  assert.equal(peekGuestIdentity(storage).guestId, 'g1');
  clearGuestIdentity(storage);
  assert.equal(peekGuestIdentity(storage), null);
});

test('honest failure wiring is present in source', () => {
  const app = readFileSync(new URL('../components/StudyPulseApp.js', import.meta.url), 'utf8');
  const circle = readFileSync(new URL('../components/sections/CirclePage.js', import.meta.url), 'utf8');
  const session = readFileSync(new URL('../components/sections/SessionPage.js', import.meta.url), 'utf8');
  // Ask circle posts the board resource, failures keep the text.
  assert.match(app, /circleCall\('resource', item\)/);
  assert.match(app, /Your stuck point is still in the box/);
  // Encourage/nudge/chat only claim success after a truthy result.
  assert.match(circle, /const sent = await circleCall\('message'/);
  assert.match(circle, /It is still in the box/);
  assert.doesNotMatch(circle, /Encouragement sent to \$\{m\.name\}\.`\); \}\}>Encourage/);
  // Practice retry and StepHeader outside the component.
  assert.match(session, /function StepHeader/);
  assert.match(session, /Try again/);
  assert.match(circle, /Try again/);
  // Reset confirms and revokes; countdown protects solo; queue retries.
  assert.match(app, /Reset this device\?/);
  assert.match(app, /accounts:logout/);
  assert.match(app, /solo session is still running/);
  assert.match(app, /flushPendingSync/);
  assert.match(app, /addEventListener\('online'/);
  // No untrue retry promises remain.
  assert.doesNotMatch(app, /Backend sync will retry later/);
});
