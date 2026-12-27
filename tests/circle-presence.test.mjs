import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeMembers, displayStatus } from '../lib/circlePresence.js';
import { backendUnavailable, functionMissing } from '../lib/backend.js';

const admin = { id: 'u-admin', name: 'Guest student', joinedAt: 1000, status: 'ready', lastSeenAt: 5000 };
const guest = { id: 'u-guest', name: 'Guest student', joinedAt: 2000, status: 'ready', lastSeenAt: 5000 };

test('fallback snapshot never removes Convex members', () => {
  const prev = [admin, guest];
  const fallbackOnlySelf = [{ id: 'local-1', name: 'Guest student' }];
  assert.deepEqual(mergeMembers(prev, fallbackOnlySelf, { authoritative: false, convexSeen: true }), prev);
});

test('fallback may seed members before first Convex snapshot', () => {
  const seed = [{ id: 'local-1', name: 'Guest student' }];
  assert.deepEqual(mergeMembers([], seed, { authoritative: false, convexSeen: false }), seed);
});

test('authoritative snapshot keeps stable order and appends joiners', () => {
  const updatedGuest = { ...guest, status: 'focusing', progress: 6 };
  const merged = mergeMembers([guest, admin], [admin, updatedGuest], { authoritative: true, convexSeen: true });
  assert.deepEqual(merged.map(m => m.id), ['u-guest', 'u-admin']);
  assert.equal(merged[0].status, 'focusing');
  const withJoiner = mergeMembers([admin], [guest, admin], { authoritative: true, convexSeen: true });
  assert.deepEqual(withJoiner.map(m => m.id), ['u-admin', 'u-guest']);
});

test('authoritative snapshot still removes members who left', () => {
  assert.deepEqual(mergeMembers([admin, guest], [admin], { authoritative: true, convexSeen: true }), [admin]);
});

test('recently seen member is ready, not idle', () => {
  const now = 100000;
  assert.equal(displayStatus({ status: 'idle', lastSeenAt: now - 5000 }, now), 'ready');
  assert.equal(displayStatus({ status: 'away', lastSeenAt: now - 1000 }, now), 'ready');
  assert.equal(displayStatus({ status: 'ready', lastSeenAt: now - 120000 }, now), 'idle');
  assert.equal(displayStatus({ status: 'ready', lastSeenAt: now - 600000 }, now), 'away');
  assert.equal(displayStatus({ status: 'focusing', lastSeenAt: now - 5000 }, now), 'focusing');
  assert.equal(displayStatus({ status: 'finished', lastSeenAt: now - 600000 }, now), 'finished');
});

test('missing new function is not a dead backend', () => {
  const missing = new Error("Could not find public function for 'circles:updateMyCircleSetup'.");
  assert.equal(functionMissing(missing), true);
  assert.equal(backendUnavailable(missing), true);
  assert.equal(functionMissing(new Error('Failed to fetch')), false);
});
