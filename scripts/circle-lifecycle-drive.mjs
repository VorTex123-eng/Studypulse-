import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

const out = '/home/hatch/workspace/your_files/studypulse-circle-lifecycle';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], { env: { ...process.env, PORT: '3226' }, stdio: 'ignore' });
await new Promise(resolve => setTimeout(resolve, 1200));
const browser = await chromium.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',
  args: ['--no-sandbox'],
});
const checks = [];
const check = (name, ok) => { checks.push([name, Boolean(ok)]); if (!ok) throw new Error(name); };

// Shared mock of the Convex sync protocol. Backend behaviour itself is
// covered by convex-test; this drive proves two real browser clients react
// to the same realtime circle state.
const state = {
  deleted: false,
  circle: {
    id: 'circle1', code: 'LIFE12', name: 'CHM101 Circle', course: 'CHM101', topic: 'Atomic Theory',
    sharedTargetMinutes: 25, intensity: 'steady', capacity: 12, pinnedAnnouncement: '',
    ownerId: 'ada', startTogetherAt: null, startTogetherBy: null, circleSessionId: null,
    circleSessionState: 'idle', circleSessionEndedAt: null, circleSessionEndedBy: null,
    updatedAt: Date.now(), streak: 0, createdAt: Date.now(),
  },
  members: [
    { id: 'ada', name: 'Ada', role: 'owner', isAdmin: true, muted: false, joinedAt: Date.now(), status: 'ready', topic: 'Atomic Theory', progress: 0, checkin: '', lastSeenAt: Date.now() },
    { id: 'tunde', name: 'Tunde', role: 'member', isAdmin: false, muted: false, joinedAt: Date.now(), status: 'ready', topic: 'Atomic Theory', progress: 0, checkin: '', lastSeenAt: Date.now() },
  ],
  messages: [], activity: [], notifications: { ada: [], tunde: [] },
};
let noteId = 0;
function notify(from, kind, text) {
  for (const member of state.members) {
    if (member.id === from) continue;
    state.notifications[member.id].unshift({
      id: `note-${++noteId}`, from: state.members.find(m => m.id === from)?.name || 'Ada',
      fromUserId: from, kind, text, at: Date.now(), readAt: null,
    });
  }
}
function circleData(userId) {
  return {
    circle: { ...state.circle },
    me: { id: userId, isAdmin: userId === 'ada', muted: false },
    members: state.members.map(m => ({ ...m, lastSeenAt: Date.now() })),
    messages: [...state.messages], resources: [], activity: [...state.activity],
    notifications: [...state.notifications[userId]], reactionCounts: [], blockedIds: [],
  };
}
const sockets = new Set();
function ts64(n) {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(BigInt(n));
  return bytes.toString('base64');
}
function sendTransition(socket, modifications) {
  const startVersion = { querySet: socket.qs, identity: 0, ts: ts64(socket.ts) };
  socket.qs = socket.clientQs;
  socket.ts += 1;
  socket.ws.send(JSON.stringify({
    type: 'Transition', startVersion,
    endVersion: { querySet: socket.qs, identity: 0, ts: ts64(socket.ts) },
    modifications,
  }));
}
function sendCircleTransition(socket) {
  if (!socket.circleQueryId && socket.circleQueryId !== 0) return;
  sendTransition(socket, [{
    type: 'QueryUpdated', queryId: socket.circleQueryId,
    value: circleData(socket.userId), logLines: [], journal: null,
  }]);
}
function broadcast() { for (const socket of sockets) if (!state.deleted) sendCircleTransition(socket); }
function userFromArgs(args) {
  const name = args?.name || '';
  if (name === 'Ada') return 'ada';
  if (name === 'Tunde') return 'tunde';
  return null;
}
async function mockSocket(ws, fixedUser) {
  const socket = { ws, userId: fixedUser, qs: 0, clientQs: 0, ts: 0, circleQueryId: null, queries: new Map() };
  sockets.add(socket);
  ws.onMessage(raw => {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (msg.type === 'ModifyQuerySet') {
      socket.clientQs = msg.newVersion;
      for (const mod of msg.modifications || []) {
        if (mod.type === 'Add') {
          socket.queries.set(mod.queryId, mod);
          const path = mod.udfPath || '';
          let value = null;
          if (path.includes('getCircle')) {
            socket.circleQueryId = mod.queryId;
            value = circleData(socket.userId);
          } else if (path.includes('getMyState')) {
            value = { user: { name: fixedUser }, diagnostic: null, progress: null, sessions: [], materials: [] };
          }
          sendTransition(socket, [{ type: 'QueryUpdated', queryId: mod.queryId, value, logLines: [], journal: null }]);
        } else if (mod.type === 'Remove') {
          if (socket.circleQueryId === mod.queryId) socket.circleQueryId = null;
          socket.queries.delete(mod.queryId);
        }
      }
      return;
    }
    if (msg.type !== 'Mutation') return;
    const path = msg.udfPath || '';
    const args = Array.isArray(msg.args) ? (msg.args[0] || {}) : (msg.args || {});
    const userId = userFromArgs(args) || socket.userId;
    socket.userId = userId;
    let result = {};
    let changed = false;
    if (path.includes('heartbeat')) {
      if (state.deleted || !state.members.some(m => m.id === userId)) {
        result = { stale: true, reason: 'not-a-member' };
      } else {
        const member = state.members.find(m => m.id === userId);
        member.status = args.status || member.status;
        member.progress = args.progress ?? member.progress;
        result = { stale: false, code: state.circle.code, status: member.status, progress: member.progress, topic: member.topic, checkin: '', lastSeenAt: Date.now(), updatedAt: Date.now() };
        changed = true;
      }
    } else if (path.includes('startTogether')) {
      state.circle.startTogetherAt = Date.now() + 10000;
      state.circle.startTogetherBy = userId;
      state.circle.circleSessionId = `session-${Date.now()}`;
      state.circle.circleSessionState = 'countdown';
      state.circle.circleSessionEndedAt = null;
      state.members.forEach(m => { m.status = 'ready'; m.progress = 0; });
      const text = 'Ada is starting the circle session in 10 seconds.';
      state.messages.push({ id: `msg-${Date.now()}`, from: 'Ada', fromUserId: 'ada', kind: 'system', text, at: Date.now(), targetUserId: null });
      notify(userId, 'start-together', text);
      result = { startTogetherAt: state.circle.startTogetherAt, circleSessionId: state.circle.circleSessionId, circleSessionState: 'countdown' };
      changed = true;
    } else if (path.includes('cancelStartTogether')) {
      state.circle.startTogetherAt = null; state.circle.circleSessionState = 'idle'; state.circle.circleSessionId = null;
      notify(userId, 'start-cancelled', 'Ada cancelled the start countdown.');
      result = { cancelled: true }; changed = true;
    } else if (path.includes('endCircleSession')) {
      state.circle.startTogetherAt = null; state.circle.circleSessionState = 'ended';
      state.circle.circleSessionId = null; state.circle.circleSessionEndedAt = Date.now(); state.circle.circleSessionEndedBy = userId;
      state.members.forEach(m => { m.status = 'ready'; m.progress = 0; });
      notify(userId, 'session-ended', 'Ada ended the circle session.');
      result = { ended: true, endedAt: state.circle.circleSessionEndedAt }; changed = true;
    } else if (path.includes('updateCircleSettings')) {
      Object.assign(state.circle, {
        name: args.name, course: args.course, topic: args.topic,
        sharedTargetMinutes: args.sharedTargetMinutes, intensity: args.intensity,
        capacity: args.capacity, pinnedAnnouncement: args.pinnedAnnouncement, updatedAt: Date.now(),
      });
      result = { ...state.circle }; changed = true;
    } else if (path.includes('completeSession')) {
      const member = state.members.find(m => m.id === userId);
      if (member) { member.status = 'finished'; member.progress = 100; }
      const name = member?.name || 'A student';
      state.messages.push({ id: `msg-${Date.now()}`, from: name, fromUserId: userId, kind: 'done', text: `${name} finished their session.`, at: Date.now(), targetUserId: null });
      notify(userId, 'session-finished', `${name} finished their session.`);
      result = { id: 'session1', duplicate: false, circleSessionEnded: false }; changed = true;
    } else if (path.includes('leaveCircle')) {
      state.members = state.members.filter(m => m.id !== userId);
      result = { left: true }; changed = true;
    } else if (path.includes('deleteCircle')) {
      state.deleted = true; state.members = [];
      result = { deleted: true };
    } else if (path.includes('markNotification')) {
      for (const list of Object.values(state.notifications)) list.forEach(n => { n.readAt = Date.now(); });
      result = { read: true, count: 1 };
    }
    ws.send(JSON.stringify({
      type: 'MutationResponse', requestId: msg.requestId, success: true,
      result, ts: ts64(socket.ts + 1), logLines: [],
    }));
    sendTransition(socket, []);
    if (changed) setTimeout(broadcast, 30);
  });
  ws.onClose(() => sockets.delete(socket));
}

async function seed(context, name, minutes) {
  const page = await context.newPage();
  page.on('dialog', dialog => dialog.accept());
  await page.goto('http://localhost:3226/index.html');
  await page.evaluate(({ name, minutes }) => {
    localStorage.setItem('studypulse-v2', JSON.stringify({
      profile: { name, email: '', guest: true }, lastProfileName: name, onboarded: true,
      course: 'CHM101', topic: 'Atomic Theory', circleCode: 'LIFE12', joined: true,
      circleName: 'CHM101 Circle', diagnosticSavedAt: Date.now(),
      plan: { minutes, intensity: name === 'Ada' ? 'deep' : 'gentle', difficultyStart: 1, why: ['Personal plan.'] },
      materialText: 'Atomic radius decreases across a period.', aiConsent: true,
    }));
    localStorage.removeItem('studypulse-session-runtime');
  }, { name, minutes });
  return page;
}

try {
  const adaContext = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const tundeContext = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  await adaContext.routeWebSocket(/\/api\/.*\/sync/, ws => mockSocket(ws, 'ada'));
  await tundeContext.routeWebSocket(/\/api\/.*\/sync/, ws => mockSocket(ws, 'tunde'));
  const errors = [];
  const ada = await seed(adaContext, 'Ada', 10);
  const tunde = await seed(tundeContext, 'Tunde', 20);
  ada.on('pageerror', e => errors.push(`Ada: ${e.message}`));
  tunde.on('pageerror', e => errors.push(`Tunde: ${e.message}`));
  await ada.waitForTimeout(900); await tunde.waitForTimeout(900);
  await ada.goto('http://localhost:3226/circle.html'); await tunde.goto('http://localhost:3226/circle.html');
  await ada.getByRole('button', { name: 'Start together in 10s' }).waitFor({ timeout: 10000 });
  await tunde.getByText('Waiting for the admin to start together').waitFor({ timeout: 10000 });
  check('only admin sees Start together', await tunde.getByRole('button', { name: 'Start together in 10s' }).count() === 0);

  await ada.getByLabel(/Topic/).first().fill('Periodicity');
  await ada.getByLabel(/Shared target minutes/).fill('35');
  await ada.getByLabel(/Shared intensity/).selectOption('deep');
  await ada.getByRole('button', { name: 'Save settings' }).click();
  try { await tunde.getByText('35 min · deep').waitFor({ timeout: 10000 }); }
  catch (error) { console.log('ADA BODY', (await ada.textContent('body')).slice(0,2000)); console.log('TUNDE BODY', (await tunde.textContent('body')).slice(0,2000)); console.log('STATE', JSON.stringify(state.circle)); throw error; }
  check('settings persist and follow realtime to member', (await tunde.textContent('body')).includes('Periodicity'));

  await ada.getByRole('button', { name: 'Start together in 10s' }).click();
  await Promise.all([
    ada.locator('.circle-countdown-overlay').waitFor({ timeout: 10000 }),
    tunde.locator('.circle-countdown-overlay').waitFor({ timeout: 10000 }),
  ]);
  check('countdown shows on both screens', true);
  check('member cannot cancel countdown', await tunde.getByRole('button', { name: 'Cancel countdown' }).count() === 0);
  await ada.screenshot({ path: `${out}/countdown-admin-mobile.png` });
  await tunde.screenshot({ path: `${out}/countdown-member-mobile.png` });

  await Promise.all([
    ada.waitForURL(/session\.html/, { timeout: 15000 }),
    tunde.waitForURL(/session\.html/, { timeout: 15000 }),
  ]);
  await ada.waitForTimeout(900);
  await tunde.waitForTimeout(900);
  const adaBody = await ada.textContent('body');
  const tundeBody = await tunde.textContent('body');
  check('both auto move to Session at zero', adaBody.includes('Session') && tundeBody.includes('Session'));
  check('personal plans start', /09:5\d|10:00/.test(adaBody) && /19:5\d|20:00/.test(tundeBody));
  await tunde.screenshot({ path: `${out}/session-member-mobile.png` });

  await tunde.getByRole('button', { name: /Finish session/ }).last().click();
  await tunde.waitForURL(/circle\.html/, { timeout: 10000 });
  await tunde.getByText('You are still in the circle').waitFor({ timeout: 10000 });
  check('finished member remains in circle', true);
  await ada.goto('http://localhost:3226/circle.html');
  await ada.getByText('Tunde finished their session').first().waitFor({ timeout: 10000 });
  check('admin notified member finished and sees finished status', (await ada.textContent('body')).includes('finished'));
  await ada.screenshot({ path: `${out}/member-finished-mobile.png` });

  await ada.getByRole('button', { name: 'End circle session' }).first().click();
  await tunde.getByText('Ada ended the circle session').first().waitFor({ timeout: 10000 });
  await ada.waitForTimeout(700);
  check('admin end resets group but keeps code', (await ada.textContent('body')).includes('LIFE12')
    && await ada.getByRole('button', { name: 'Start together in 10s' }).count() === 1);
  check('ended member returns to ready circle', (await tunde.textContent('body')).includes('Waiting for the admin'));
  await tunde.screenshot({ path: `${out}/session-ended-mobile.png` });

  await tunde.getByRole('button', { name: 'Leave circle' }).click();
  await tunde.getByRole('button', { name: 'Create a circle' }).waitFor({ timeout: 10000 });
  const local = await tunde.evaluate(() => JSON.parse(localStorage.getItem('studypulse-v2')));
  check('leave clears local active circle', local.joined === false && local.circleCode === '');
  check('no raw Convex error shown', !(await tunde.textContent('body')).includes('ConvexError'));
  check('no horizontal overflow', await ada.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
    && await tunde.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  check('no page errors', errors.length === 0);
  if (errors.length) console.log(errors.join('\n'));
  console.log(checks.map(([name, ok]) => `${ok ? 'PASS' : 'FAIL'} ${name}`).join('\n'));
  console.log(`Circle lifecycle drive: ${checks.filter(([, ok]) => ok).length}/${checks.length} pass`);
  await adaContext.close();
  await tundeContext.close();
} finally {
  await browser.close();
  srv.kill();
}
