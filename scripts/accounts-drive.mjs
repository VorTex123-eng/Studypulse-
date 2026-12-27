import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

// Two-client account drive with a mocked Convex account store:
// guest upgrade on phone 1 keeps diagnostic/circle/progress, phone 2
// gets duplicate + wrong-password errors, then signs in and restores
// the account state, signs out, and sees the honest reset message.
const out = '/home/hatch/workspace/your_files/studypulse-accounts';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], { env: { ...process.env, PORT: '3232' }, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',
  args: ['--no-sandbox'],
});
const checks = [];
const check = (name, ok) => { checks.push([name, Boolean(ok)]); if (!ok) throw new Error(name); console.log('ok -', name); };

const store = {
  account: null,
  sessions: new Set(),
  materialText: '',
};
const serverState = () => ({
  user: store.account
    ? { id: 'user1', name: store.account.name, email: store.account.email, isGuest: false, account: true, emailVerified: false, materialSync: store.account.materialSync, createdAt: Date.now(), lastSeenAt: Date.now() }
    : { id: 'guest1', name: 'Guest student', email: '', isGuest: true, account: false, createdAt: Date.now(), lastSeenAt: Date.now() },
  diagnostic: store.account ? {
    course: 'CHM101', topic: 'Periodicity', customTopic: '', style: 'worked-example',
    confidence: 3, energy: 3, sleep: 7, stress: 2, timeAvailable: 30, calendar: '',
    answers: {}, scoreBefore: 50,
    plan: { minutes: 25, intensity: 'steady', gapFocus: 'weak parts', recovery: null, why: ['Fits today.'], topic: 'Periodicity', style: 'worked-example', difficultyStart: 1, burnoutRisk: 'low' },
    savedAt: Date.now(),
  } : null,
  progress: { totalSessions: 1, totalMinutes: 20, totalCorrect: 3, totalAnswered: 4, lastSessionAt: Date.now(), updatedAt: Date.now() },
  sessions: store.account ? [{
    id: 'sess-1', at: Date.now() - 3600_000, course: 'CHM101', topic: 'Periodicity',
    minutes: 20, correct: 3, answered: 4, score: 75, energy: 3, stress: 2, fuzzy: '', reflection: 'Clearer',
  }] : [],
  materials: store.materialText ? [{
    id: 'mat1', name: 'Periodicity notes', source: 'paste', wordCount: 40, charCount: store.materialText.length,
    contentHash: 'a'.repeat(64), text: store.materialText, createdAt: Date.now(), updatedAt: Date.now(),
  }] : [],
  circles: store.account ? [{
    code: 'ACCT12', name: 'CHM Circle', course: 'CHM101', topic: 'Periodicity', capacity: 12,
    role: 'owner', isAdmin: true,
    personal: { minutes: 25, energy: 3, intensity: 'steady', materialChoice: 'mine' },
    joinedAt: Date.now(),
  }] : [],
});

function ts64(n) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b.toString('base64'); }
function mockSocket(ws) {
  const socket = { ws, qs: 0, clientQs: 0, ts: 0 };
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
        const path = mod.udfPath || '';
        let value = null;
        if (path.includes('getMyState')) value = serverState();
        else if (path.includes('getCircle')) {
          value = {
            circle: { id: 'c1', code: 'ACCT12', name: 'CHM Circle', course: 'CHM101', topic: 'Periodicity', sharedTargetMinutes: 25, intensity: 'steady', capacity: 12, pinnedAnnouncement: '', ownerId: 'user1', startTogetherAt: null, circleSessionState: 'idle', sharedMaterialText: '', sharedMaterialName: '', sharedMaterialState: 'never', createdAt: Date.now(), updatedAt: Date.now(), streak: 0 },
            me: { id: 'user1', isAdmin: true, muted: false, setup: null },
            members: [{ id: 'user1', name: store.account?.name || 'Guest student', role: 'owner', isAdmin: true, status: 'ready', topic: 'Periodicity', progress: 0, checkin: '', lastSeenAt: Date.now(), setup: null }],
            messages: [], resources: [], activity: [], notifications: [], reactionCounts: [], blockedIds: [],
          };
        }
        sendTransition([{ type: 'QueryUpdated', queryId: mod.queryId, value, logLines: [], journal: null }]);
      }
      return;
    }
    if (msg.type !== 'Mutation' && msg.type !== 'Action') return;
    const path = msg.udfPath || '';
    const args = Array.isArray(msg.args) ? (msg.args[0] || {}) : (msg.args || {});
    let result = {};
    let error = null;
    const newSession = () => {
      const token = randomBytes(32).toString('hex');
      store.sessions.add(token);
      return { sessionToken: token, sessionExpiresAt: Date.now() + 30 * 24 * 3600_000 };
    };
    if (path.includes('accounts:signUp')) {
      if (store.account && store.account.email === args.email) {
        error = 'An account with this email already exists. Sign in instead';
      } else {
        store.account = { name: args.name, email: args.email, password: args.password, materialSync: Boolean(args.materialSync) };
        result = {
          user: { id: 'user1', name: args.name, email: args.email, isGuest: false, account: true, emailVerified: false, materialSync: Boolean(args.materialSync) },
          upgraded: true,
          preserved: { diagnostic: true, circles: 1, sessions: 1, totalMinutes: 20 },
          ...newSession(),
        };
      }
    } else if (path.includes('accounts:logIn')) {
      if (!store.account || store.account.email !== args.email || store.account.password !== args.password) {
        error = 'Email or password is incorrect';
      } else {
        result = {
          user: { id: 'user1', name: store.account.name, email: store.account.email, isGuest: false, account: true, emailVerified: false, materialSync: store.account.materialSync },
          ...newSession(),
        };
      }
    } else if (path.includes('accounts:requestPasswordReset')) {
      result = { ok: true, emailConfigured: false, message: 'Password reset email is not set up yet, so no email was sent. Your account is unchanged.' };
    } else if (path.includes('accounts:logout')) {
      if (args.sessionToken) store.sessions.delete(args.sessionToken);
      result = { loggedOut: true };
    } else if (path.includes('study:syncMaterialText')) {
      store.materialText = args.text || '';
      result = { synced: true, updatedAt: Date.now() };
    } else if (path.includes('accounts:setMaterialSync')) {
      if (store.account) store.account.materialSync = Boolean(args.materialSync);
      result = { materialSync: Boolean(args.materialSync) };
    } else if (path.includes('heartbeat')) {
      result = { stale: false, code: 'ACCT12', status: 'ready', progress: 0, topic: 'Periodicity', checkin: '', lastSeenAt: Date.now(), updatedAt: Date.now() };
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

async function seedGuest(context) {
  const page = await context.newPage();
  page.on('dialog', d => d.accept());
  await page.goto('http://localhost:3232/index.html');
  await page.evaluate(() => {
    localStorage.setItem('studypulse-v2', JSON.stringify({
      profile: { name: 'Guest student', email: '', guest: true, account: false },
      lastProfileName: 'Guest student', lastProfileEmail: '', onboarded: true,
      course: 'CHM101', topic: 'Periodicity', circleCode: 'ACCT12', joined: true,
      circleName: 'CHM Circle', diagnosticSavedAt: Date.now() - 60000,
      plan: { minutes: 25, intensity: 'steady', difficultyStart: 1, why: ['Fits today.'] },
      materialText: 'Atomic radius decreases across a period because effective nuclear charge rises while shielding changes slowly. '.repeat(3),
      materialName: 'Periodicity notes', materialSource: 'paste', aiConsent: true, energy: 3,
      sessionsList: [{ id: 'sess-1', at: Date.now() - 3600_000, course: 'CHM101', topic: 'Periodicity', minutes: 20, correct: 3, answered: 4, energy: 3, stress: 2 }],
      circlePersonal: { minutes: 25, energy: 3, intensity: 'steady', materialChoice: 'mine', materialText: '', materialName: '', materialSource: '' },
    }));
    localStorage.removeItem('studypulse-session-runtime');
    localStorage.removeItem('studypulse-account-session-v1');
  });
  return page;
}

try {
  const phone = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  for (const context of [phone, desktop]) {
    await context.routeWebSocket(/\/api\/.*\/sync/, ws => mockSocket(ws));
    await context.route('**/api/circle**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ members: [], messages: [], resources: [] }) }));
    await context.route('**/api/ai', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ mode: 'gemini', text: 'ok' }) }));
  }
  const errors = [];
  const page1 = await seedGuest(phone);
  page1.on('pageerror', e => errors.push(`phone: ${e.message}`));
  await page1.goto('http://localhost:3232/today.html');
  await page1.getByRole('button', { name: 'Open navigation menu' }).click();
  await page1.getByText('Save this guest work to an account').waitFor({ timeout: 10000 });
  check('guest drawer offers upgrade keeping work', true);
  await page1.locator('#drawer-account-name').fill('Ada');
  await page1.locator('#drawer-account-email').fill('ada@example.com');
  await page1.locator('#drawer-account-password').fill('CircleFocus!42');
  await page1.locator('#drawer-account-repeat-password').fill('CircleFocus!42');
  await page1.locator('.drawer-account .account-check-row input[type="checkbox"]').check();
  await page1.getByRole('button', { name: 'Create account and keep my work' }).click();
  await page1.getByText('Account active').waitFor({ timeout: 10000 });
  check('guest upgrade creates account in drawer', true);
  check('upgrade message names kept work', (await page1.textContent('body')).includes('Kept your diagnostic, circle, 1 finished session'));
  const phoneStorage = await page1.evaluate(() => ({
    session: localStorage.getItem('studypulse-account-session-v1'),
    state: localStorage.getItem('studypulse-v2'),
  }));
  check('session token stored, password nowhere in local state',
    Boolean(phoneStorage.session) && !phoneStorage.state.includes('CircleFocus!42') && !phoneStorage.session.includes('CircleFocus!42'));
  check('material synced to account store', store.materialText.includes('Atomic radius'));
  await page1.screenshot({ path: `${out}/upgrade-drawer-mobile.png` });
  await page1.reload();
  await page1.getByRole('button', { name: 'Open navigation menu' }).click();
  await page1.getByText('Account active').waitFor({ timeout: 10000 });
  check('account survives reload on phone 1', true);

  const page2 = await desktop.newPage();
  page2.on('dialog', d => d.accept());
  page2.on('pageerror', e => errors.push(`desktop: ${e.message}`));
  await page2.goto('http://localhost:3232/index.html#signin');
  await page2.getByRole('tab', { name: 'Sign in' }).click();
  await page2.locator('#account-login-email').fill('ada@example.com');
  await page2.locator('#account-password').fill('WrongFocus!42');
  await page2.getByRole('button', { name: 'Sign in', exact: true }).last().click();
  await page2.getByText('Email or password is incorrect').waitFor({ timeout: 10000 });
  check('wrong password shows one clear error', true);

  await page2.getByRole('tab', { name: 'Create account' }).click();
  await page2.locator('#account-name').fill('Ada');
  await page2.locator('#account-email').fill('ada@example.com');
  await page2.locator('#account-password').fill('CircleFocus!42');
  await page2.locator('#account-repeat-password').fill('CircleFocus!42');
  await page2.getByRole('button', { name: 'Create account', exact: true }).last().click();
  await page2.getByText(/already exists/).waitFor({ timeout: 10000 });
  check('duplicate email is refused clearly', true);
  await page2.screenshot({ path: `${out}/duplicate-desktop.png` });

  await page2.getByRole('tab', { name: 'Sign in' }).click();
  await page2.locator('#account-login-email').fill('ada@example.com');
  await page2.locator('#account-password').fill('CircleFocus!42');
  await page2.getByRole('button', { name: 'Sign in', exact: true }).last().click();
  await page2.waitForURL(/today\.html/, { timeout: 10000 });
  await page2.getByText(/Start reading|CHM101/).first().waitFor({ timeout: 10000 });
  await page2.waitForTimeout(500);
  const restored = await page2.evaluate(() => JSON.parse(localStorage.getItem('studypulse-v2')));
  check('second device restores diagnostic and circle',
    restored.course === 'CHM101' && restored.circleCode === 'ACCT12' && restored.joined === true);
  check('second device restores progress and synced material',
    restored.sessionsList.length === 1 && restored.materialText.includes('Atomic radius'));
  check('second device profile is the account', restored.profile.account === true && restored.profile.email === 'ada@example.com');
  await page2.screenshot({ path: `${out}/second-device-today-desktop.png` });

  await page2.getByRole('button', { name: 'Open navigation menu' }).click();
  await page2.getByText('Account active').waitFor({ timeout: 10000 });
  await page2.locator('.drawer-account').getByRole('button', { name: 'Sign out' }).click();
  await page2.waitForURL(/index\.html/, { timeout: 10000 });
  const afterLogout = await page2.evaluate(() => localStorage.getItem('studypulse-account-session-v1'));
  check('logout clears session on second device', !afterLogout);

  await page2.goto('http://localhost:3232/index.html#signin');
  await page2.getByRole('tab', { name: 'Sign in' }).click();
  await page2.getByRole('button', { name: 'Forgot password?' }).click();
  await page2.locator('#account-forgot-email').fill('ada@example.com');
  await page2.getByRole('button', { name: 'Send reset link' }).click();
  await page2.getByText(/no email was sent/).waitFor({ timeout: 10000 });
  check('forgot password is honest while email is not set up', true);
  await page2.screenshot({ path: `${out}/reset-pending-desktop.png` });

  check('no page errors', errors.length === 0);
  if (errors.length) console.log(errors);
  console.log(`PASS ${checks.length}/${checks.length}`);
} finally {
  await browser.close();
  srv.kill();
}
