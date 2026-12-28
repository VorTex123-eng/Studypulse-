import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

// Instant email-confirmation sync drive. Three signed-in clients share
// one mocked Convex account store with real query broadcasts:
// - laptop waits on account.html settings, email not confirmed
// - a Today page shows the reminder banner
// - phone opens the confirmation link and taps Confirm my email
// The laptop must show Email confirmed and move to Today by itself,
// and the Today banner must clear, both with no refresh.
const out = '/home/hatch/workspace/your_files/studypulse-email-confirm-sync';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], { env: { ...process.env, PORT: '3233' }, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',
  args: ['--no-sandbox'],
});
const checks = [];
const check = (name, ok) => { checks.push([name, Boolean(ok)]); if (!ok) throw new Error(name); console.log('ok -', name); };
const waitBoot = async (page) => page.waitForFunction(() => !document.querySelector('.boot-screen'), null, { timeout: 10000 });

const store = { emailVerified: false, verifyToken: randomBytes(32).toString('hex'), used: new Set() };
const serverState = () => ({
  user: {
    id: 'user1', name: 'Ada', email: 'ada@example.com', isGuest: false, account: true,
    emailVerified: store.emailVerified, materialSync: false, createdAt: Date.now(), lastSeenAt: Date.now(),
  },
  diagnostic: null,
  progress: { totalSessions: 0, totalMinutes: 0, totalCorrect: 0, totalAnswered: 0, lastSessionAt: null, updatedAt: Date.now() },
  sessions: [], materials: [], circles: [],
});

function ts64(n) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b.toString('base64'); }
const sockets = new Set();
function broadcastState() {
  for (const socket of sockets) {
    const modifications = [...socket.queries.entries()]
      .filter(([, path]) => path.includes('getMyState'))
      .map(([queryId]) => ({ type: 'QueryUpdated', queryId, value: serverState(), logLines: [], journal: null }));
    if (modifications.length) socket.sendTransition(modifications);
  }
}
function mockSocket(ws) {
  const socket = { ws, qs: 0, clientQs: 0, ts: 0, queries: new Map() };
  socket.sendTransition = (modifications) => {
    const startVersion = { querySet: socket.qs, identity: 0, ts: ts64(socket.ts) };
    socket.qs = socket.clientQs; socket.ts += 1;
    ws.send(JSON.stringify({ type: 'Transition', startVersion, endVersion: { querySet: socket.qs, identity: 0, ts: ts64(socket.ts) }, modifications }));
  };
  sockets.add(socket);
  ws.onClose(() => sockets.delete(socket));
  ws.onMessage(raw => {
    let msg; try { msg = JSON.parse(String(raw)); } catch { return; }
    if (msg.type === 'ModifyQuerySet') {
      socket.clientQs = msg.newVersion;
      for (const mod of msg.modifications || []) {
        if (mod.type === 'Remove') { socket.queries.delete(mod.queryId); continue; }
        if (mod.type !== 'Add') continue;
        socket.queries.set(mod.queryId, mod.udfPath || '');
        let value = null;
        if ((mod.udfPath || '').includes('getMyState')) value = serverState();
        socket.sendTransition([{ type: 'QueryUpdated', queryId: mod.queryId, value, logLines: [], journal: null }]);
      }
      return;
    }
    if (msg.type !== 'Mutation' && msg.type !== 'Action') return;
    const path = msg.udfPath || '';
    const args = Array.isArray(msg.args) ? (msg.args[0] || {}) : (msg.args || {});
    let result = {};
    let error = null;
    if (path.includes('accounts:verifyEmail')) {
      if (!args.token || args.token !== store.verifyToken || store.used.has(args.token)) {
        error = 'That confirmation link is invalid or has expired. Sign in and ask for a new one';
      } else {
        store.used.add(args.token);
        store.emailVerified = true;
        result = {
          verified: true, alreadyVerified: false,
          user: { id: 'user1', name: 'Ada', email: 'ada@example.com', isGuest: false, account: true, emailVerified: true, materialSync: false },
          message: 'Email confirmed. Thanks, your account is fully set up.',
        };
      }
    } else if (path.includes('accounts:resendVerificationEmail')) {
      result = store.emailVerified
        ? { ok: true, configured: true, sent: false, alreadyVerified: true, message: 'Your email is already confirmed.' }
        : { ok: true, configured: true, sent: true, alreadyVerified: false, cooldownSeconds: 0, message: 'Confirmation email sent to ada@example.com. It expires in 24 hours. You can keep using StudyPulse before you confirm.' };
    } else if (path.includes('heartbeat')) {
      result = { stale: false };
    }
    const responseType = msg.type === 'Action' ? 'ActionResponse' : 'MutationResponse';
    if (error) {
      ws.send(JSON.stringify({ type: responseType, requestId: msg.requestId, success: false, result: `Server Error\nUncaught ConvexError: ${error}`, logLines: [] }));
    } else {
      ws.send(JSON.stringify({ type: responseType, requestId: msg.requestId, success: true, result, ts: ts64(socket.ts + 1), logLines: [] }));
      // The user row changed: every subscribed device hears it live.
      if (path.includes('accounts:verifyEmail')) setTimeout(broadcastState, 60);
    }
    socket.sendTransition([]);
  });
}

async function seedSignedIn(context, url) {
  const page = await context.newPage();
  page.on('dialog', d => d.accept());
  await page.goto('http://localhost:3233/index.html');
  await page.evaluate(() => {
    localStorage.setItem('studypulse-v2', JSON.stringify({
      profile: {
        name: 'Ada', email: 'ada@example.com', guest: false, account: true,
        materialSync: false, emailVerified: false, createdAt: Date.now() - 60000,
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
    localStorage.removeItem('studypulse-session-runtime');
    localStorage.removeItem('studypulse-email-banner-dismissed-v1');
  });
  await page.goto(url);
  await waitBoot(page);
  return page;
}

try {
  const laptopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const todayCtx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const phoneCtx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  for (const context of [laptopCtx, todayCtx, phoneCtx]) {
    await context.routeWebSocket(/\/api\/.*\/sync/, ws => mockSocket(ws));
    await context.route('**/api/circle**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ members: [], messages: [], resources: [] }) }));
    await context.route('**/api/ai', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ mode: 'gemini', text: 'ok' }) }));
  }
  const errors = [];

  // Laptop waits on the account page, unverified.
  const laptop = await seedSignedIn(laptopCtx, 'http://localhost:3233/account.html?mode=settings&next=%2Ftoday.html');
  laptop.on('pageerror', e => errors.push(`laptop: ${e.message}`));
  await laptop.getByText(/Email not confirmed yet/).waitFor({ timeout: 10000 });
  check('laptop account page waits unverified and says it updates by itself',
    (await laptop.locator('.account-page-card').innerText()).includes('no refresh needed'));
  await laptop.evaluate(() => { window.__noReload = 'laptop-waiting'; });
  await laptop.screenshot({ path: `${out}/laptop-waiting-desktop.png` });

  // Today page shows the reminder banner, full use open.
  const today = await seedSignedIn(todayCtx, 'http://localhost:3233/today.html');
  today.on('pageerror', e => errors.push(`today: ${e.message}`));
  await today.getByText('Confirm your email when you can.').waitFor({ timeout: 10000 });
  check('today banner shows while unverified, nothing locked',
    (await today.locator('.email-verify-banner').innerText()).includes('Nothing is locked'));
  await today.evaluate(() => { window.__noReload = 'today-banner'; });
  await today.screenshot({ path: `${out}/today-banner-mobile.png` });

  // Phone opens the emailed link and confirms.
  const phone = await seedSignedIn(phoneCtx, `http://localhost:3233/account.html?mode=verify&verifyToken=${store.verifyToken}&next=%2Ftoday.html`);
  phone.on('pageerror', e => errors.push(`phone: ${e.message}`));
  await phone.getByRole('heading', { name: 'Confirm your email' }).first().waitFor({ timeout: 10000 });
  await phone.getByRole('button', { name: 'Confirm my email' }).click();
  check('phone confirmation reached the store', await phone.waitForFunction(
    () => document.body.innerText.includes('Email confirmed'), null, { timeout: 10000 },
  ).then(() => store.emailVerified === true));

  // Laptop: confirmed state appears with no refresh, then Today.
  await laptop.getByText('Taking you to Today').waitFor({ timeout: 10000 });
  check('laptop shows Email confirmed instantly, no refresh',
    await laptop.evaluate(() => window.__noReload) === 'laptop-waiting'
    && (await laptop.locator('.email-confirmed-banner').innerText()).includes('Email confirmed.'));
  await laptop.screenshot({ path: `${out}/laptop-confirmed-desktop.png` });
  await laptop.waitForURL(/\/today\.html($|\?)/, { timeout: 10000 });
  check('laptop redirects to Today by itself', true);
  await waitBoot(laptop);
  check('laptop banner is gone on Today after redirect',
    await laptop.locator('.email-verify-banner').count() === 0);
  const laptopState = await laptop.evaluate(() => JSON.parse(localStorage.getItem('studypulse-v2')));
  check('laptop local profile now verified', laptopState.profile.emailVerified === true);
  await laptop.screenshot({ path: `${out}/laptop-today-desktop.png` });

  // Today page: banner clears live, same page load.
  await today.waitForFunction(
    () => !document.querySelector('.email-verify-banner'), null, { timeout: 10000 },
  );
  check('today banner clears live with no refresh',
    await today.evaluate(() => window.__noReload) === 'today-banner');
  const todayState = await today.evaluate(() => JSON.parse(localStorage.getItem('studypulse-v2')));
  check('today local profile now verified', todayState.profile.emailVerified === true);
  await today.screenshot({ path: `${out}/today-cleared-mobile.png` });

  // Settings loaded already verified must not bounce to Today.
  await laptop.goto('http://localhost:3233/account.html?mode=settings&next=%2Ftoday.html');
  await waitBoot(laptop);
  await laptop.getByText('Email confirmed.').first().waitFor({ timeout: 10000 });
  await laptop.waitForTimeout(1800);
  check('already verified settings page stays put',
    laptop.url().includes('account.html')
    && await laptop.locator('.email-confirmed-banner').count() === 0);

  check('no page errors', errors.length === 0);
  if (errors.length) console.log(errors);
  console.log(`PASS ${checks.length}/${checks.length}`);
} finally {
  await browser.close();
  srv.kill();
}
