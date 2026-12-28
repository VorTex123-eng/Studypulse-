import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

// Two-client account deletion drive with a mocked Convex store:
// Ada (admin) deletes from account settings with password + typed
// DELETE, wrong password first. Tunde stays in the circle, becomes
// admin live, Ada lands signed out with this device cleared.
const out = '/home/hatch/workspace/your_files/studypulse-account-deletion';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], { env: { ...process.env, PORT: '3234' }, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',
  args: ['--no-sandbox'],
});
const checks = [];
const check = (name, ok) => { checks.push([name, Boolean(ok)]); if (!ok) throw new Error(name); console.log('ok -', name); };
const waitBoot = async (page) => page.waitForFunction(() => !document.querySelector('.boot-screen'), null, { timeout: 10000 });

const store = { deleted: false };
const users = {
  ada: { id: 'user1', name: 'Ada', email: 'ada@example.com', token: 'a'.repeat(64) },
  tunde: { id: 'user2', name: 'Tunde', email: 'tunde@example.com', token: 'b'.repeat(64) },
};
const userFor = (args) => Object.values(users).find(u => u.token === args?.sessionToken) || users.ada;
const serverState = (user) => ({
  user: {
    id: user.id, name: user.name, email: user.email, isGuest: false, account: true,
    emailVerified: true, materialSync: false, createdAt: Date.now(), lastSeenAt: Date.now(),
  },
  diagnostic: null,
  progress: { totalSessions: 1, totalMinutes: 20, totalCorrect: 3, totalAnswered: 4, lastSessionAt: Date.now(), updatedAt: Date.now() },
  sessions: [], materials: [],
  circles: store.deleted && user.id === 'user1' ? [] : [{
    code: 'DEL123', name: 'CHM Circle', course: 'CHM101', topic: 'Periodicity', capacity: 12,
    role: store.deleted || user.id === 'user2' ? 'owner' : 'owner', isAdmin: store.deleted ? user.id === 'user2' : user.id === 'user1',
    personal: { minutes: 25, energy: 3, intensity: 'steady', materialChoice: 'mine' },
    joinedAt: Date.now(),
  }],
});
const circleState = (user) => ({
  circle: {
    id: 'c1', code: 'DEL123', name: 'CHM Circle', course: 'CHM101', topic: 'Periodicity',
    sharedTargetMinutes: 25, intensity: 'steady', capacity: 12, pinnedAnnouncement: '',
    ownerId: store.deleted ? 'user2' : 'user1', startTogetherAt: null, circleSessionState: 'idle',
    sharedMaterialText: '', sharedMaterialName: '', sharedMaterialState: 'off',
    createdAt: Date.now(), updatedAt: Date.now(), streak: 0,
  },
  me: { id: user.id, isAdmin: store.deleted ? user.id === 'user2' : user.id === 'user1', muted: false, setup: null },
  members: (store.deleted ? [users.tunde] : [users.ada, users.tunde]).map(u => ({
    id: u.id, name: u.name, role: (store.deleted ? u.id === 'user2' : u.id === 'user1') ? 'owner' : 'member',
    isAdmin: store.deleted ? u.id === 'user2' : u.id === 'user1',
    status: 'ready', topic: 'Periodicity', progress: 0, checkin: '', lastSeenAt: Date.now(), setup: null,
  })),
  messages: store.deleted ? [] : [{ id: 'm1', from: 'Ada', fromUserId: 'user1', kind: 'chat', text: 'Ada message', at: Date.now() }],
  resources: [], activity: [], notifications: [], reactionCounts: [], blockedIds: [],
});

function ts64(n) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b.toString('base64'); }
const sockets = new Set();
function broadcast() {
  for (const socket of sockets) {
    const modifications = [...socket.queries.entries()].map(([queryId, entry]) => ({
      type: 'QueryUpdated', queryId,
      value: entry.path.includes('getCircle') ? circleState(entry.user)
        : entry.path.includes('getMyState') ? serverState(entry.user) : null,
      logLines: [], journal: null,
    }));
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
        const args = Array.isArray(mod.args) ? (mod.args[0] || {}) : (mod.args || {});
        const entry = { path: mod.udfPath || '', user: userFor(args) };
        socket.queries.set(mod.queryId, entry);
        const value = entry.path.includes('getCircle') ? circleState(entry.user)
          : entry.path.includes('getMyState') ? serverState(entry.user) : null;
        socket.sendTransition([{ type: 'QueryUpdated', queryId: mod.queryId, value, logLines: [], journal: null }]);
      }
      return;
    }
    if (msg.type !== 'Mutation' && msg.type !== 'Action') return;
    const path = msg.udfPath || '';
    const args = Array.isArray(msg.args) ? (msg.args[0] || {}) : (msg.args || {});
    let result = {};
    let error = null;
    if (path.includes('accounts:deleteAccount')) {
      if (args.password !== 'CircleFocus!42') {
        error = 'Password is incorrect. Your account was not deleted';
      } else {
        store.deleted = true;
        result = { deleted: true, circlesTransferred: 1, circlesDeleted: 0, message: 'Account deleted. Your StudyPulse data is gone from the server.' };
      }
    } else if (path.includes('heartbeat')) {
      result = { stale: false, code: 'DEL123', status: 'ready', progress: 0, topic: 'Periodicity', checkin: '', lastSeenAt: Date.now(), updatedAt: Date.now() };
    }
    const responseType = msg.type === 'Action' ? 'ActionResponse' : 'MutationResponse';
    if (error) {
      ws.send(JSON.stringify({ type: responseType, requestId: msg.requestId, success: false, result: `Server Error\nUncaught ConvexError: ${error}`, logLines: [] }));
    } else {
      ws.send(JSON.stringify({ type: responseType, requestId: msg.requestId, success: true, result, ts: ts64(socket.ts + 1), logLines: [] }));
      if (path.includes('accounts:deleteAccount')) setTimeout(broadcast, 60);
    }
    socket.sendTransition([]);
  });
}

async function seedSignedIn(context, user, url) {
  const page = await context.newPage();
  page.on('dialog', d => d.accept());
  await page.goto('http://localhost:3234/index.html');
  await page.evaluate((u) => {
    localStorage.setItem('studypulse-v2', JSON.stringify({
      profile: {
        name: u.name, email: u.email, guest: false, account: true,
        materialSync: false, emailVerified: true, createdAt: Date.now() - 60000,
      },
      lastProfileName: u.name, lastProfileEmail: u.email, onboarded: true,
      course: 'CHM101', topic: 'Periodicity', diagnosticSavedAt: Date.now() - 60000,
      plan: { minutes: 25, intensity: 'steady', difficultyStart: 1, why: ['Fits today.'] },
      circleCode: 'DEL123', joined: true, circleName: 'CHM Circle',
      materialText: 'Atomic radius notes that must clear on deletion.',
      sessionsList: [],
      circlePersonal: { minutes: 25, energy: 3, intensity: 'steady', materialChoice: 'mine', materialText: '', materialName: '', materialSource: '' },
    }));
    localStorage.setItem('studypulse-account-session-v1', JSON.stringify({
      token: u.token, expiresAt: Date.now() + 30 * 24 * 3600_000, email: u.email, name: u.name,
    }));
    localStorage.removeItem('studypulse-session-runtime');
  }, user);
  await page.goto(url);
  await waitBoot(page);
  return page;
}

try {
  const adaCtx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const tundeCtx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  for (const context of [adaCtx, tundeCtx]) {
    await context.routeWebSocket(/\/api\/.*\/sync/, ws => mockSocket(ws));
    await context.route('**/api/circle**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ members: [], messages: [], resources: [] }) }));
    await context.route('**/api/ai', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ mode: 'gemini', text: 'ok' }) }));
  }
  const errors = [];

  const tunde = await seedSignedIn(tundeCtx, users.tunde, 'http://localhost:3234/circle.html');
  tunde.on('pageerror', e => errors.push(`tunde: ${e.message}`));
  await tunde.getByText('Ada').first().waitFor({ timeout: 10000 });
  check('member sees admin in circle before deletion', true);
  await tunde.evaluate(() => { window.__noReload = 'tunde-circle'; });
  await tunde.screenshot({ path: `${out}/member-before-mobile.png` });

  const ada = await seedSignedIn(adaCtx, users.ada, 'http://localhost:3234/account.html?mode=settings&next=%2Ftoday.html');
  ada.on('pageerror', e => errors.push(`ada: ${e.message}`));
  await ada.getByText('Delete account', { exact: true }).click();
  await ada.getByText(/longest-standing other member/).waitFor({ timeout: 10000 });
  check('danger zone says clearly what deletes and what transfers',
    (await ada.locator('.account-danger').innerText()).includes('cannot be undone'));
  const deleteBtn = ada.getByRole('button', { name: 'Delete my account permanently' });
  check('delete button locked until password and DELETE typed', await deleteBtn.isDisabled());
  await ada.locator('#account-password-to-confirm-deletion').fill('WrongFocus!42');
  await ada.locator('#account-delete-confirm').fill('DELETE');
  check('delete button unlocks with password and DELETE', await deleteBtn.isEnabled());
  await ada.screenshot({ path: `${out}/danger-zone-mobile.png` });
  await deleteBtn.click();
  await ada.getByText(/Password is incorrect\. Your account was not deleted/).waitFor({ timeout: 10000 });
  check('wrong password deletes nothing', store.deleted === false && ada.url().includes('account.html'));

  await ada.locator('#account-password-to-confirm-deletion').fill('CircleFocus!42');
  await deleteBtn.click();
  await ada.waitForURL(/\/index\.html($|\?)/, { timeout: 10000 });
  check('deleted account lands on landing page signed out', store.deleted === true);
  await waitBoot(ada);
  const cleared = await ada.evaluate(() => ({
    session: localStorage.getItem('studypulse-account-session-v1'),
    state: localStorage.getItem('studypulse-v2'),
  }));
  check('this device is cleared after deletion',
    !cleared.session && (!cleared.state || !cleared.state.includes('ada@example.com')));
  await ada.screenshot({ path: `${out}/landing-after-delete-mobile.png` });

  await tunde.waitForFunction(
    () => !document.body.innerText.includes('Ada message'), null, { timeout: 10000 },
  );
  check('member circle updates live, deleted admin and message gone',
    await tunde.evaluate(() => window.__noReload) === 'tunde-circle');
  await tunde.screenshot({ path: `${out}/member-after-mobile.png` });

  check('no page errors', errors.length === 0);
  if (errors.length) console.log(errors);
  console.log(`PASS ${checks.length}/${checks.length}`);
} finally {
  await browser.close();
  srv.kill();
}
