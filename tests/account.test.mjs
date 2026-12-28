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
import {
  accountHref,
  accountReturnTarget,
  cleanAccountMode,
  parseAccountRoute,
  safeReturnPath,
} from '../lib/accountRoute.js';
import {
  EMAIL_CONFIRMED_REDIRECT,
  serverEmailConfirmed,
  shouldShowEmailConfirmed,
} from '../lib/emailVerification.js';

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

test('account page modes and links preserve return destination and invite', () => {
  assert.equal(cleanAccountMode('LOGIN'), 'login');
  assert.equal(cleanAccountMode('drawer'), 'create');
  assert.equal(
    accountHref({ mode: 'login', next: '/board.html' }),
    '/account.html?mode=login&next=%2Fboard.html',
  );
  assert.equal(
    accountHref({ mode: 'create', next: '/circle.html?join=abc234', join: 'abc234' }),
    '/account.html?mode=create&next=%2Fcircle.html%3Fjoin%3DABC234&join=ABC234',
  );
  assert.deepEqual(
    parseAccountRoute('?mode=forgot&next=/progress.html&join=join12'),
    { mode: 'forgot', next: '/progress.html', join: 'JOIN12', resetToken: '', verifyToken: '' },
  );
  assert.equal(parseAccountRoute('?join=join12').next, '/circle.html?join=JOIN12');
  assert.equal(parseAccountRoute(`?resetToken=${'a'.repeat(64)}`).mode, 'reset');
  const verifyToken = 'c'.repeat(64);
  assert.equal(
    accountHref({ mode: 'verify', verifyToken, next: '/today.html' }),
    `/account.html?mode=verify&next=%2Ftoday.html&verifyToken=${verifyToken}`,
  );
  assert.deepEqual(parseAccountRoute(`?mode=verify&verifyToken=${verifyToken}`), {
    mode: 'verify', next: '', join: '', resetToken: '', verifyToken,
  });
  assert.equal(parseAccountRoute('?mode=verify&verifyToken=short').verifyToken, '');
});

test('unverified banner and resend live outside the drawer form', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = await readFile(new URL('../components/StudyPulseApp.js', import.meta.url), 'utf8');
  const panel = await readFile(new URL('../components/AccountPanel.js', import.meta.url), 'utf8');
  assert.match(app, /email-verify-banner/);
  assert.match(app, /Nothing is locked/);
  assert.match(app, /accounts:resendVerificationEmail/);
  assert.match(app, /accounts:verifyEmail/);
  assert.match(panel, /Send confirmation email/);
  assert.match(panel, /Confirm my email/);
  assert.doesNotMatch(panel, /—/);
});

test('confirmation on another device is recognised only for the same account', () => {
  const profile = { account: true, email: 'ada@example.com', emailVerified: false };
  const server = { user: { account: true, email: 'ADA@example.com', emailVerified: true } };
  assert.equal(serverEmailConfirmed(server, profile), true);
  assert.equal(serverEmailConfirmed({ user: { account: true, email: 'other@example.com', emailVerified: true } }, profile), false);
  assert.equal(serverEmailConfirmed({ user: { account: true, email: 'ada@example.com', emailVerified: false } }, profile), false);
  assert.equal(serverEmailConfirmed(server, { ...profile, emailVerified: true }), false);
  assert.equal(serverEmailConfirmed(server, { account: false, email: 'ada@example.com', emailVerified: false }), false);
  assert.equal(serverEmailConfirmed(null, profile), false);
});

test('account page shows confirmed and redirects only on the unverified to verified flip', async () => {
  const verified = { account: true, email: 'ada@example.com', emailVerified: true };
  assert.equal(EMAIL_CONFIRMED_REDIRECT, '/today.html');
  assert.equal(shouldShowEmailConfirmed({ section: 'account', profile: verified, wasUnverified: true, handled: false }), true);
  // Settings loaded already verified: stay put, no surprise redirect.
  assert.equal(shouldShowEmailConfirmed({ section: 'account', profile: verified, wasUnverified: false, handled: false }), false);
  // Other pages only clear the banner, they never redirect.
  assert.equal(shouldShowEmailConfirmed({ section: 'today', profile: verified, wasUnverified: true, handled: false }), false);
  assert.equal(shouldShowEmailConfirmed({ section: 'account', profile: verified, wasUnverified: true, handled: true }), false);
  assert.equal(shouldShowEmailConfirmed({ section: 'account', profile: { ...verified, emailVerified: false }, wasUnverified: true, handled: false }), false);

  const { readFile } = await import('node:fs/promises');
  const app = await readFile(new URL('../components/StudyPulseApp.js', import.meta.url), 'utf8');
  // Live subscription while unverified, poll fallback, confirmed state.
  assert.match(app, /subscribeBackend\('study:getMyState'/);
  assert.match(app, /serverEmailConfirmed\(server, stateRef\.current\.profile\)/);
  assert.match(app, /email-confirmed-banner/);
  assert.match(app, /Email confirmed\./);
  assert.match(app, /Taking you to Today/);
  // Resend limits and unverified full use are untouched.
  assert.match(app, /accounts:resendVerificationEmail/);
  assert.match(app, /Nothing is locked/);
});

test('account deletion danger zone needs password and typed DELETE', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = await readFile(new URL('../components/StudyPulseApp.js', import.meta.url), 'utf8');
  const panel = await readFile(new URL('../components/AccountPanel.js', import.meta.url), 'utf8');
  assert.match(panel, /account-danger/);
  assert.match(panel, /Delete my account permanently/);
  assert.match(panel, /Type DELETE to confirm/);
  assert.match(panel, /longest-standing other member/);
  assert.match(panel, /This cannot be undone/);
  assert.match(app, /accounts:deleteAccount/);
  assert.match(app, /Run the Convex sync, then try again\. Nothing was deleted/);
  assert.match(app, /clearAccountSession\(\)/);
  assert.doesNotMatch(panel, /—/);
});

test('reset link wins over signed-in settings, change password stays separate', async () => {
  const { readFile } = await import('node:fs/promises');
  const panel = await readFile(new URL('../components/AccountPanel.js', import.meta.url), 'utf8');
  const page = await readFile(new URL('../components/sections/AccountPage.js', import.meta.url), 'utf8');
  // Signed-in settings must never swallow a reset link.
  assert.match(panel, /profile\?\.account && mode !== 'reset' && mode !== 'forgot'/);
  assert.ok(page.indexOf('resetToken') < page.indexOf("'settings'"));
  // Reset form: New + Repeat only. Settings: Current + New + Repeat.
  const resetForm = panel.slice(panel.indexOf("mode === 'reset' &&"));
  assert.doesNotMatch(resetForm, /Current password/);
  assert.match(resetForm, /New password/);
  assert.match(resetForm, /Request a new reset link/);
  assert.match(panel, /passwordField\('Current password'/);
});

test('account return destination cannot leave StudyPulse or loop to auth', () => {
  assert.equal(safeReturnPath('/diagnostic.html'), '/diagnostic.html');
  assert.equal(safeReturnPath('/circle.html?join=abc234&next=https://evil.example'), '/circle.html?join=ABC234');
  assert.equal(safeReturnPath('https://evil.example/today.html'), '/today.html');
  assert.equal(safeReturnPath('//evil.example/today.html'), '/today.html');
  assert.equal(safeReturnPath('/account.html?mode=login'), '/today.html');
  assert.equal(safeReturnPath('/index.html#signin'), '/today.html');
  assert.equal(safeReturnPath('javascript:alert(1)'), '/today.html');
  assert.equal(accountReturnTarget({ next: '/session.html', join: 'ABC234' }), '/circle.html?join=ABC234');
  assert.equal(accountReturnTarget({ next: '/session.html', join: 'ABC234', joined: true }), '/session.html');
});

test('account.html has a Vercel rewrite to the account route', async () => {
  const { readFile } = await import('node:fs/promises');
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.ok(config.rewrites.some(route => route.source === '/account.html' && route.destination === '/account'));
});
