import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

// Password reset vs change password are separate flows:
// - reset link opened while signed in shows only New + Repeat,
//   never Current password, then signs in and moves to Today
// - invalid reset link says so clearly and offers a new link
// - signed-in settings Change password keeps Current + New + Repeat
const out = '/home/hatch/workspace/your_files/studypulse-password-reset';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], { env: { ...process.env, PORT: '3235' }, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',
  args: ['--no-sandbox'],
});
const checks = [];
const check = (name, ok) => { checks.push([name, Boolean(ok)]); if (!ok) throw new Error(name); console.log('ok -', name); };
const waitBoot = async (page) => page.waitForFunction(() => !document.querySelector('.boot-screen'), null, { timeout: 10000 });

const store = { password: 'CircleFocus!42', resetToken: randomBytes(32).toString('hex'), used: new Set() };
const serverState = () => ({
  user: {
    id: 'user1', name: 'Ada', email: 'ada@example.com', isGuest: false, account: true,
    emailVerified: true, materialSync: false, createdAt: Date.now(), lastSeenAt: Date.now(),
  },
  diagnostic: null,
  progress: { totalSessions: 0, totalMinutes: 0, totalCorrect: 0, totalAnswered: 0, lastSessionAt: null, updatedAt: Date.now() },
  sessions: [], materials: [], circles: [],
});
function ts64(n) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b.toString('base64'); }
function mockSocket(ws) {
  const socket = { qs: 0, clientQs: 0, ts: 0 };
  const sendTransition = (modifications) => {
    const startVersion = { querySet: socket.qs, identity: 0, ts: ts64(socket.ts) };
    socket.qs = socket.clientQs; socket.ts += 1;
    ws.send(JSON.stringify({ type: 'Transition', startVersion, endVersion: { querySet: socket.qs, identity: 0, ts: ts64(socket.ts) }, modifications }));
  };
  ws.onMessage(raw => {
    let msg; try { msg = JSON.parse(String(raw)); } catch { return; }
    if (msg.type === 'ModifyQuerySet') {
      socket.clientQs = msg.newVersion;
      for (const mod of msg.modifications || []) {
        if (mod.type !== 'Add') continue;
        const value = (mod.udfPath || '').includes('getMyState') ? serverState() : null;
        sendTransition([{ type: 'QueryUpdated', queryId: mod.queryId, value, logLines: [], journal: null }]);
      }
      return;
    }
    if (msg.type !== 'Mutation' && msg.type !== 'Action') return;
    const path = msg.udfPath || '';
    const args = Array.isArray(msg.args) ? (msg.args[0] || {}) : (msg.args || {});
    let result = {};
    let error = null;
    if (path.includes('accounts:resetPassword')) {
      if (!args.token || args.token !== store.resetToken || store.used.has(args.token)) {
        error = 'That reset link is invalid or has expired. Request a new one';
      } else {
        store.used.add(args.token);
        store.password = args.password;
        result = {
          user: { id: 'user1', name: 'Ada', email: 'ada@example.com', isGuest: false, account: true, emailVerified: true, materialSync: false },
          sessionToken: randomBytes(32).toString('hex'),
          sessionExpiresAt: Date.now() + 30 * 24 * 3600_000,
        };
      }
    } else if (path.includes('accounts:changePassword')) {
      if (args.currentPassword !== store.password) error = 'Current password is incorrect';
      else { store.password = args.newPassword; result = { updated: true, message: 'Password changed. Other devices were signed out.' }; }
    } else if (path.includes('accounts:requestPasswordReset')) {
      result = { ok: true, emailConfigured: true, message: 'If an account exists for that email, a reset link is on its way. It expires in 30 minutes.' };
    } else if (path.includes('heartbeat')) {
      result = { stale: false };
    }
    const responseType = msg.type === 'Action' ? 'ActionResponse' : 'MutationResponse';
    if (error) {
      ws.send(JSON.stringify({ type: responseType, requestId: msg.requestId, success: false, result: `Server Error\nUncaught ConvexError: ${error}`, logLines: [] }));
    } else {
      ws.send(JSON.stringify({ type: responseType, requestId: msg.requestId, success: true, result, ts: ts64(socket.ts + 1), logLines: [] }));
    }
    sendTransition([]);
  });
}

async function seed(context, signedIn, url) {
  const page = await context.newPage();
  page.on('dialog', d => d.accept());
  await page.goto('http://localhost:3235/index.html');
  await page.evaluate((isSignedIn) => {
    if (isSignedIn) {
      localStorage.setItem('studypulse-v2', JSON.stringify({
        profile: {
          name: 'Ada', email: 'ada@example.com', guest: false, account: true,
          materialSync: false, emailVerified: true, createdAt: Date.now() - 60000,
        },
        lastProfileName: 'Ada', lastProfileEmail: 'ada@example.com', onboarded: true,
        course: 'CHM101', topic: 'Periodicity', diagnosticSavedAt: Date.now() - 60000,
        plan: { minutes: 25, intensity: 'steady', difficultyStart: 1, why: ['Fits today.'] },
        sessionsList: [],
        circlePersonal: { minutes: 25, energy: 3, intensity: 'steady', materialChoice: 'mine', materialText: '', materialName: '', materialSource: '' },
      }));
      localStorage.setItem('studypulse-account-session-v1', JSON.stringify({
        token: 'a'.repeat(64), expiresAt: Date.now() + 30 * 24 * 3600_000,
        email: 'ada@example.com', name: 'Ada',
      }));
    } else {
      localStorage.removeItem('studypulse-v2');
      localStorage.removeItem('studypulse-account-session-v1');
    }
    localStorage.removeItem('studypulse-session-runtime');
  }, signedIn);
  await page.goto(url);
  await waitBoot(page);
  return page;
}

try {
  const contexts = [];
  for (let i = 0; i < 3; i++) {
    const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
    await context.routeWebSocket(/\/api\/.*\/sync/, ws => mockSocket(ws));
    await context.route('**/api/circle**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ members: [], messages: [], resources: [] }) }));
    await context.route('**/api/ai', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ mode: 'gemini', text: 'ok' }) }));
    contexts.push(context);
  }
  const errors = [];

  // 1. Reset link while signed in: New + Repeat only, no Current.
  const resetPage = await seed(contexts[0], true,
    `http://localhost:3235/account.html?mode=reset&resetToken=${store.resetToken}&next=%2Ftoday.html`);
  resetPage.on('pageerror', e => errors.push(`reset: ${e.message}`));
  await resetPage.getByRole('heading', { name: 'Choose a new password' }).first().waitFor({ timeout: 10000 });
  const resetText = await resetPage.locator('.account-page-card').innerText();
  check('signed-in reset link lands on Choose a new password, not settings',
    resetText.includes('Choose a new password') && !resetText.includes('Account settings'));
  check('reset form has no current password field',
    !resetText.includes('Current password')
    && await resetPage.locator('#account-current-password').count() === 0
    && await resetPage.locator('#account-new-password').count() === 1
    && await resetPage.locator('#account-repeat-new-password').count() === 1);
  await resetPage.screenshot({ path: `${out}/reset-signed-in-mobile.png` });
  await resetPage.locator('#account-new-password').fill('NewFocus!4242');
  await resetPage.locator('#account-repeat-new-password').fill('NewFocus!4242');
  await resetPage.getByRole('button', { name: 'Reset password and sign in' }).click();
  await resetPage.getByText(/Password reset\. You are signed in/).waitFor({ timeout: 10000 });
  check('reset succeeds and says signed in', store.password === 'NewFocus!4242');
  await resetPage.waitForURL(/\/today\.html($|\?)/, { timeout: 10000 });
  check('after reset it moves to Today by itself', true);
  await waitBoot(resetPage);
  await resetPage.screenshot({ path: `${out}/today-after-reset-mobile.png` });

  // 2. Invalid reset link signed out: clear error, new link route.
  const invalidPage = await seed(contexts[1], false,
    `http://localhost:3235/account.html?mode=reset&resetToken=${'9'.repeat(64)}`);
  invalidPage.on('pageerror', e => errors.push(`invalid: ${e.message}`));
  await invalidPage.getByRole('heading', { name: 'Choose a new password' }).first().waitFor({ timeout: 10000 });
  check('signed-out reset link also has no current password field',
    await invalidPage.locator('#account-current-password').count() === 0);
  await invalidPage.locator('#account-new-password').fill('AnotherFocus!42');
  await invalidPage.locator('#account-repeat-new-password').fill('AnotherFocus!42');
  await invalidPage.getByRole('button', { name: 'Reset password and sign in' }).click();
  await invalidPage.getByText(/invalid or has expired\. Request a new one/).waitFor({ timeout: 10000 });
  check('invalid reset link is refused clearly', store.password === 'NewFocus!4242');
  await invalidPage.screenshot({ path: `${out}/reset-invalid-mobile.png` });
  await invalidPage.getByRole('button', { name: 'Request a new reset link' }).click();
  await invalidPage.getByRole('button', { name: 'Send reset link' }).waitFor({ timeout: 10000 });
  check('invalid link offers requesting a new reset link', true);

  // 3. Signed-in settings change password keeps Current + New + Repeat.
  const settingsPage = await seed(contexts[2], true,
    'http://localhost:3235/account.html?mode=settings&next=%2Ftoday.html');
  settingsPage.on('pageerror', e => errors.push(`settings: ${e.message}`));
  await settingsPage.locator('summary', { hasText: 'Change password' }).click();
  await settingsPage.locator('#account-current-password').waitFor({ timeout: 10000 });
  check('settings change password keeps Current, New and Repeat',
    await settingsPage.locator('#account-current-password').count() === 1
    && await settingsPage.locator('#account-new-password').count() === 1
    && await settingsPage.locator('#account-repeat-new-password').count() === 1);
  await settingsPage.screenshot({ path: `${out}/change-password-settings-mobile.png` });
  await settingsPage.locator('#account-current-password').fill('WrongFocus!42');
  await settingsPage.locator('#account-new-password').fill('FinalFocus!4242');
  await settingsPage.locator('#account-repeat-new-password').fill('FinalFocus!4242');
  await settingsPage.getByRole('button', { name: 'Change password' }).click();
  await settingsPage.getByText('Current password is incorrect').waitFor({ timeout: 10000 });
  check('wrong current password is refused in settings', store.password === 'NewFocus!4242');
  await settingsPage.locator('#account-current-password').fill('NewFocus!4242');
  await settingsPage.getByRole('button', { name: 'Change password' }).click();
  await settingsPage.getByText(/Password changed/).waitFor({ timeout: 10000 });
  check('correct current password changes password in settings', store.password === 'FinalFocus!4242');

  check('no page errors', errors.length === 0);
  if (errors.length) console.log(errors);
  console.log(`PASS ${checks.length}/${checks.length}`);
} finally {
  await browser.close();
  srv.kill();
}
