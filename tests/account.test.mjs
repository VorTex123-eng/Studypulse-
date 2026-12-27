import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accountProfileFrom,
  emailLooksValid,
  normalizeEmail,
  passwordChecks,
  passwordProblem,
  sessionIsValid,
} from '../lib/account.js';
import {
  clearAccountSession,
  getAccountSession,
  setAccountSession,
} from '../lib/backend.js';

test('email normalization and validation', () => {
  assert.equal(normalizeEmail('  Ada@Example.COM '), 'ada@example.com');
  assert.equal(emailLooksValid('ada@example.com'), true);
  assert.equal(emailLooksValid('ada@example'), false);
  assert.equal(emailLooksValid('ada example.com'), false);
});

test('strong password policy mirrors the server', () => {
  assert.equal(passwordProblem('CircleFocus!42', 'ada@example.com', 'Ada'), '');
  assert.match(passwordProblem('short', 'ada@example.com', 'Ada'), /at least 10/);
  assert.match(passwordProblem('alllowercase1', 'ada@example.com', 'Ada'), /three of/);
  assert.match(passwordProblem('Password123', 'ada@example.com', 'Ada'), /too common/);
  assert.match(passwordProblem('EghosaFocus!42', 'eghosa@example.com', 'Eghosa'), /too common|contains/);
  assert.equal(passwordChecks('CircleFocus!42').every(check => check.ok), true);
});

test('account session storage drops expired sessions', () => {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  setAccountSession({ token: 'a'.repeat(64), expiresAt: Date.now() + 60_000, email: 'ada@example.com', name: 'Ada' }, storage);
  assert.equal(getAccountSession(storage).email, 'ada@example.com');
  assert.equal(sessionIsValid(getAccountSession(storage)), true);
  setAccountSession({ token: 'b'.repeat(64), expiresAt: Date.now() - 1000 }, storage);
  assert.equal(getAccountSession(storage), null);
  setAccountSession({ token: 'c'.repeat(64), expiresAt: Date.now() + 60_000 }, storage);
  clearAccountSession(storage);
  assert.equal(getAccountSession(storage), null);
});

test('account profile keeps identity fields and material choice', () => {
  const profile = accountProfileFrom(
    { name: 'Ada', email: 'ADA@example.com', materialSync: true, emailVerified: false },
    123456,
    { createdAt: 42 },
  );
  assert.deepEqual(profile, {
    name: 'Ada',
    email: 'ada@example.com',
    guest: false,
    account: true,
    materialSync: true,
    emailVerified: false,
    sessionExpiresAt: 123456,
    createdAt: 42,
  });
});
