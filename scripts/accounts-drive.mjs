import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

// Two-client account drive with a mocked Convex account store:
// drawer has status + Sign up / Sign in button only, guest upgrade on
// dedicated account.html keeps diagnostic/circle/progress, phone 2
// gets duplicate + wrong-password errors, then signs in and restores
// the account state, signs out on account.html, sees the honest reset
// message, and a signed-out invite survives account entry.
const out = '/home/hatch/workspace/your_files/studypulse-account-page';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], { env: { ...process.env, PORT: '3232' }, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',
  args: ['--no-sandbox'],
});
const checks = [];
const check = (name, ok) => { checks.push([name, Boolean(ok)]); if (!ok) throw new Error(name); console.log('ok -', name); };
const waitBoot = async (page) => page.waitForFunction(() => !document.querySelector('.boot-screen'), null, { timeout: 10000 });

const store = {
  account: null,
  sessions: new Set(),
  materialText: '',
  emailVerified: false,
  verifyToken: '',
  usedVerifyTokens: new Set(),
  lastVerifySentAt: 0,
};
const serverState = () => ({
  user: store.account
    ? { id: 'user1', name: store.account.name, email: store.account.email, isGuest: false, account: true, emailVerified: store.emailVerified, materialSync: store.account.materialSync, createdAt: Date.now(), lastSeenAt: Date.now() }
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
        store.emailVerified = false;
        store.verifyToken = randomBytes(32).toString('hex');
        store.lastVerifySentAt = Date.now();
        result = {
          user: { id: 'user1', name: args.name, email: args.email, isGuest: false, account: true, emailVerified: false, materialSync: Boolean(args.materialSync) },
          upgraded: true,
          preserved: { diagnostic: true, circles: 1, sessions: 1, totalMinutes: 20 },
          verificationEmail: {
            configured: true, sent: true, alreadyVerified: false, cooldownSeconds: 0,
            message: `Confirmation email sent to ${args.email}. It expires in 24 hours. You can keep using StudyPulse before you confirm.`,
          },
          ...newSession(),
        };
      }
    } else if (path.includes('accounts:logIn')) {
      if (!store.account || store.account.email !== args.email || store.account.password !== args.password) {
        error = 'Email or password is incorrect';
      } else {
        result = {
          user: { id: 'user1', name: store.account.name, email: store.account.email, isGuest: false, account: true, emailVerified: store.emailVerified, materialSync: store.account.materialSync },
          ...newSession(),
        };
      }
    } else if (path.includes('accounts:resendVerificationEmail')) {
      if (store.emailVerified) {
        result = { ok: true, configured: true, sent: false, alreadyVerified: true, message: 'Your email is already confirmed.' };
      } else if (Date.now() - store.lastVerifySentAt < 60_000) {
        const seconds = Math.ceil((60_000 - (Date.now() - store.lastVerifySentAt)) / 1000);
        result = {
          ok: true, configured: true, sent: false, alreadyVerified: false, cooldownSeconds: seconds,
          message: `A confirmation email was sent recently. Wait ${seconds} seconds, then try again.`,
        };
      } else {
        store.verifyToken = randomBytes(32).toString('hex');
        store.lastVerifySentAt = Date.now();
        result = {
          ok: true, configured: true, sent: true, alreadyVerified: false, cooldownSeconds: 0,
          message: `Confirmation email sent to ${store.account.email}. It expires in 24 hours. You can keep using StudyPulse before you confirm.`,
        };
      }
    } else if (path.includes('accounts:verifyEmail')) {
      if (!args.token || args.token !== store.verifyToken || store.usedVerifyTokens.has(args.token)) {
        error = 'That confirmation link is invalid or has expired. Sign in and ask for a new one';
      } else {
        store.usedVerifyTokens.add(args.token);
        store.emailVerified = true;
        result = {
          verified: true, alreadyVerified: false,
          user: { id: 'user1', name: store.account.name, email: store.account.email, isGuest: false, account: true, emailVerified: true, materialSync: store.account.materialSync },
          message: 'Email confirmed. Thanks, your account is fully set up.',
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
    } else if (path.includes('circles:joinCircle')) {
      result = { code: args.code, joined: true };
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
  await page1.getByText('Guest student').first().waitFor({ timeout: 10000 });
  const drawerText = await page1.locator('.drawer').innerText();
  check('guest drawer shows status and Sign up / Sign in button only',
    drawerText.includes('Your work is on this device')
    && drawerText.includes('Sign up / Sign in')
    && await page1.locator('.drawer input, .drawer form, .drawer .account-panel').count() === 0);
  const drawerHref = await page1.locator('.drawer-account-btn').getAttribute('href');
  check('drawer button targets dedicated account page with return path',
    drawerHref === '/account.html?mode=create&next=%2Ftoday.html');
  await page1.waitForTimeout(550);
  await page1.screenshot({ path: `${out}/drawer-guest-mobile.png` });
  await page1.locator('.drawer-account-btn').click();
  await page1.waitForURL(/account\.html\?mode=create/, { timeout: 10000 });
  await page1.getByRole('heading', { name: 'Keep your guest work' }).waitFor({ timeout: 10000 });
  check('drawer click opens fresh account page in upgrade mode', true);
  check('account page has no bottom nav or floating CTA',
    await page1.locator('.bottom-nav').count() === 0 && await page1.locator('.floating-cta').count() === 0);
  check('account page mobile has no horizontal overflow',
    await page1.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await page1.locator('#account-name').fill('Ada');
  await page1.locator('#account-email').fill('ada@example.com');
  await page1.locator('#account-password').fill('CircleFocus!42');
  await page1.locator('#account-repeat-password').fill('CircleFocus!42');
  await page1.locator('.account-page-card .account-check-row input[type="checkbox"]').check();
  await waitBoot(page1);
  await page1.evaluate(() => window.scrollTo(0, 0));
  await page1.screenshot({ path: `${out}/account-upgrade-mobile.png` });
  await page1.getByRole('button', { name: 'Create account and keep my work' }).click();
  await page1.getByText(/Account created\. Kept your diagnostic, circle, 1 finished session\. Confirmation email sent to ada@example\.com/).waitFor({ timeout: 10000 });
  check('guest upgrade success is clear on account page', true);
  const phoneStorage = await page1.evaluate(() => ({
    session: localStorage.getItem('studypulse-account-session-v1'),
    state: localStorage.getItem('studypulse-v2'),
  }));
  check('session token stored, password nowhere in local state',
    Boolean(phoneStorage.session) && !phoneStorage.state.includes('CircleFocus!42') && !phoneStorage.session.includes('CircleFocus!42'));
  check('material synced to account store', store.materialText.includes('Atomic radius'));
  await page1.getByRole('link', { name: 'Continue to StudyPulse' }).click();
  await page1.waitForURL(/today\.html/, { timeout: 10000 });
  check('upgrade Continue returns to Today', true);
  await page1.getByText('Confirm your email when you can.').waitFor({ timeout: 10000 });
  check('unverified banner shows and says nothing is locked',
    (await page1.locator('.email-verify-banner').innerText()).includes('Nothing is locked'));
  await waitBoot(page1);
  await page1.evaluate(() => window.scrollTo(0, 0));
  await page1.screenshot({ path: `${out}/email-banner-mobile.png` });
  await page1.getByRole('link', { name: 'Send confirmation email' }).click();
  await page1.waitForURL(/account\.html\?mode=settings/, { timeout: 10000 });
  await page1.getByText(/Email not confirmed yet/).waitFor({ timeout: 10000 });
  await page1.getByRole('button', { name: 'Send confirmation email' }).click();
  await page1.getByText(/sent recently\. Wait \d+ seconds/).waitFor({ timeout: 10000 });
  check('settings resend respects cooldown with a clear message', true);
  await waitBoot(page1);
  await page1.evaluate(() => window.scrollTo(0, 0));
  await page1.screenshot({ path: `${out}/account-verify-settings-mobile.png` });
  const emailedToken = store.verifyToken;
  await page1.goto(`http://localhost:3232/account.html?mode=verify&verifyToken=${emailedToken}&next=%2Ftoday.html`);
  await page1.getByRole('heading', { name: 'Confirm your email' }).first().waitFor({ timeout: 10000 });
  await waitBoot(page1);
  await page1.evaluate(() => window.scrollTo(0, 0));
  await page1.screenshot({ path: `${out}/account-verify-mobile.png` });
  await page1.getByRole('button', { name: 'Confirm my email' }).click();
  await page1.getByText('Email confirmed. Thanks, your account is fully set up.').waitFor({ timeout: 10000 });
  check('verify link confirms on explicit tap', store.emailVerified === true);
  await page1.getByRole('link', { name: 'Continue to StudyPulse' }).click();
  await page1.waitForURL(/today\.html/, { timeout: 10000 });
  await page1.waitForTimeout(600);
  check('banner is gone after confirmation',
    await page1.locator('.email-verify-banner').count() === 0);
  await page1.goto(`http://localhost:3232/account.html?mode=verify&verifyToken=${emailedToken}`);
  await page1.getByRole('button', { name: 'Confirm my email' }).click();
  await page1.getByText(/invalid or has expired/).waitFor({ timeout: 10000 });
  check('reused confirmation link is refused clearly', true);
  await page1.goto(`http://localhost:3232/account.html?mode=verify&verifyToken=${'9'.repeat(64)}`);
  await page1.getByRole('button', { name: 'Confirm my email' }).click();
  await page1.getByText(/invalid or has expired/).waitFor({ timeout: 10000 });
  check('expired or unknown confirmation link is refused clearly', true);
  await page1.goto('http://localhost:3232/today.html');
  await page1.waitForURL(/today\.html/, { timeout: 10000 });
  await page1.reload();
  await page1.getByRole('button', { name: 'Open navigation menu' }).click();
  await page1.getByText('Account active').waitFor({ timeout: 10000 });
  check('signed-in drawer shows status and settings button only',
    await page1.locator('.drawer input, .drawer form, .drawer .account-panel').count() === 0
    && (await page1.locator('.drawer-account-btn').innerText()).includes('Account settings'));
  await page1.locator('.drawer-account-btn').click();
  await page1.waitForURL(/account\.html\?mode=settings/, { timeout: 10000 });
  await page1.getByRole('heading', { name: 'Account settings' }).first().waitFor({ timeout: 10000 });
  check('account settings page shows material sync, password and sign out',
    await page1.locator('.account-page-card .account-check-row input[type="checkbox"]').isChecked()
    && (await page1.locator('.account-page-card').innerText()).includes('Change password')
    && await page1.getByRole('button', { name: 'Sign out' }).isVisible());
  await waitBoot(page1);
  await page1.evaluate(() => window.scrollTo(0, 0));
  await page1.screenshot({ path: `${out}/account-settings-mobile.png` });
  await page1.getByRole('link', { name: /Back to StudyPulse/ }).click();
  await page1.waitForURL(/today\.html/, { timeout: 10000 });
  check('settings back link returns to Today', true);

  const page2 = await desktop.newPage();
  page2.on('dialog', d => d.accept());
  page2.on('pageerror', e => errors.push(`desktop: ${e.message}`));
  await page2.goto('http://localhost:3232/index.html');
  check('landing has account links and no account form',
    await page2.locator('#account-email, #account-password, .account-panel').count() === 0
    && await page2.getByRole('link', { name: 'Create account' }).isVisible()
    && await page2.getByRole('link', { name: 'Sign in', exact: true }).last().isVisible());
  await waitBoot(page2);
  await page2.locator('#signin').scrollIntoViewIfNeeded();
  await page2.waitForTimeout(350);
  await page2.screenshot({ path: `${out}/landing-account-links-desktop.png` });
  await page2.getByRole('link', { name: 'Sign in', exact: true }).last().click();
  await page2.waitForURL(/account\.html\?mode=login/, { timeout: 10000 });
  await page2.getByRole('heading', { name: 'Welcome back' }).waitFor({ timeout: 10000 });
  check('landing Sign in opens dedicated account page login mode', true);
  check('account page desktop has no horizontal overflow',
    await page2.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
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
  await waitBoot(page2);
  await page2.evaluate(() => window.scrollTo(0, 0));
  await page2.screenshot({ path: `${out}/account-duplicate-desktop.png` });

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
  check('second device drawer has no account form',
    await page2.locator('.drawer input, .drawer form, .drawer .account-panel').count() === 0);
  await page2.locator('.drawer-account-btn').click();
  await page2.waitForURL(/account\.html\?mode=settings/, { timeout: 10000 });
  await page2.getByRole('button', { name: 'Sign out' }).click();
  await page2.getByText('Signed out. Sign in again when you are ready.').waitFor({ timeout: 10000 });
  await page2.waitForURL(/account\.html\?mode=login/, { timeout: 10000 });
  const afterLogout = await page2.evaluate(() => localStorage.getItem('studypulse-account-session-v1'));
  check('logout on account page clears session and shows login', !afterLogout);

  await page2.getByRole('button', { name: 'Forgot password?' }).click();
  await page2.locator('#account-forgot-email').fill('ada@example.com');
  await page2.getByRole('button', { name: 'Send reset link' }).click();
  await page2.getByText(/no email was sent/).waitFor({ timeout: 10000 });
  check('forgot password is honest while email is not set up', true);
  await waitBoot(page2);
  await page2.evaluate(() => window.scrollTo(0, 0));
  await page2.screenshot({ path: `${out}/account-reset-pending-desktop.png` });

  const inviteContext = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  await inviteContext.routeWebSocket(/\/api\/.*\/sync/, ws => mockSocket(ws));
  await inviteContext.route('**/api/circle**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ members: [], messages: [], resources: [] }) }));
  await inviteContext.route('**/api/ai', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ mode: 'gemini', text: 'ok' }) }));
  const page3 = await inviteContext.newPage();
  page3.on('dialog', d => d.accept());
  page3.on('pageerror', e => errors.push(`invite: ${e.message}`));
  await page3.goto('http://localhost:3232/circle.html?join=JOIN12');
  await page3.waitForURL(/account\.html\?mode=create/, { timeout: 10000 });
  await page3.getByText('Circle invite kept').waitFor({ timeout: 10000 });
  const inviteUrl = new URL(page3.url());
  check('signed-out invite lands on account page with code and return path',
    inviteUrl.searchParams.get('join') === 'JOIN12'
    && inviteUrl.searchParams.get('next') === '/circle.html?join=JOIN12'
    && await page3.evaluate(() => sessionStorage.getItem('studypulse-pending-join-v1')) === 'JOIN12');
  await waitBoot(page3);
  await page3.evaluate(() => window.scrollTo(0, 0));
  await page3.screenshot({ path: `${out}/account-invite-mobile.png` });
  await page3.getByRole('button', { name: 'Continue as guest' }).click();
  await page3.waitForURL(/circle\.html\?join=JOIN12/, { timeout: 10000 });
  await page3.waitForFunction(() => {
    const state = JSON.parse(localStorage.getItem('studypulse-v2') || '{}');
    return state.joined === true && state.circleCode === 'JOIN12'
      && !sessionStorage.getItem('studypulse-pending-join-v1');
  }, null, { timeout: 10000 });
  check('guest entry from account page auto-joins kept invite', true);
  await inviteContext.close();

  check('no page errors', errors.length === 0);
  if (errors.length) console.log(errors);
  console.log(`PASS ${checks.length}/${checks.length}`);
} finally {
  await browser.close();
  srv.kill();
}
