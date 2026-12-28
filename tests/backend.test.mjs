import test from 'node:test';
import assert from 'node:assert/strict';
import { backendUnavailable, cleanBackendError, convexConfig, getGuestIdentity, isStaleCircleError, storedCredential } from '../lib/backend.js';

test('Convex stays disabled without flag and valid URL', () => {
  assert.equal(convexConfig({}).enabled, false);
  assert.equal(convexConfig({ NEXT_PUBLIC_CONVEX_URL: 'https://studypulse-test.convex.cloud' }).enabled, false);
  assert.equal(convexConfig({
    NEXT_PUBLIC_STUDYPULSE_CONVEX_ENABLED: '1',
    NEXT_PUBLIC_CONVEX_URL: 'https://studypulse-test.convex.cloud',
  }).enabled, true);
  assert.equal(convexConfig({
    NEXT_PUBLIC_STUDYPULSE_CONVEX_ENABLED: '1',
    NEXT_PUBLIC_CONVEX_URL: 'https://example.com',
  }).enabled, false);
  // Regional deployment URLs carry an extra label and must be accepted.
  const regional = convexConfig({
    NEXT_PUBLIC_STUDYPULSE_CONVEX_ENABLED: '1',
    NEXT_PUBLIC_CONVEX_URL: 'https://lovely-platypus-943.eu-west-1.convex.cloud',
  });
  assert.equal(regional.enabled, true);
  assert.equal(regional.url, 'https://lovely-platypus-943.eu-west-1.convex.cloud');
});

test('backendUnavailable only matches deployment or network failures', () => {
  assert.equal(backendUnavailable(new Error("Could not find public function for 'circles:getCircle'.")), true);
  assert.equal(backendUnavailable(new Error('Failed to fetch')), true);
  assert.equal(backendUnavailable(new Error('Circle code was not found.')), false);
  assert.equal(backendUnavailable(new Error('Not a member of this circle.')), false);
});

test('guest identity is stable on the device and high entropy', () => {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
  };
  const first = getGuestIdentity(storage);
  const second = getGuestIdentity(storage);
  assert.deepEqual(second, first);
  assert.match(first.guestId, /^guest_[a-f0-9]{24}$/);
  assert.match(first.guestToken, /^[a-f0-9]{64}$/);
});

test('raw Convex errors are cleaned and stale circle errors are detected', () => {
  const raw = new Error('[Request ID: abc] Server Error Uncaught ConvexError: Join this circle first Called by client');
  assert.equal(isStaleCircleError(raw), true);
  assert.equal(cleanBackendError(raw), 'That circle is no longer active for this account. Join again with a current code.');
  assert.equal(cleanBackendError(new Error('ConvexError: Only the circle admin can do that')), 'Only the circle admin can do that');
});

test('storedCredential reads session first, then guest, and never creates one', () => {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  assert.equal(storedCredential(storage), null);
  assert.equal(values.size, 0, 'reading a credential must not create an identity');
  values.set('studypulse-guest-identity-v1', JSON.stringify({ guestId: 'guest_123', guestToken: 'tok' }));
  assert.deepEqual(storedCredential(storage), { guestId: 'guest_123', guestToken: 'tok' });
  values.set('studypulse-account-session-v1', JSON.stringify({
    token: 'session-token', expiresAt: Date.now() + 60000, email: 'a@example.com', name: 'Ada',
  }));
  assert.deepEqual(storedCredential(storage), { sessionToken: 'session-token' });
  // Expired session falls back to the guest identity.
  values.set('studypulse-account-session-v1', JSON.stringify({ token: 'old', expiresAt: Date.now() - 1 }));
  assert.deepEqual(storedCredential(storage), { guestId: 'guest_123', guestToken: 'tok' });
  assert.equal(storedCredential(null), null);
});
