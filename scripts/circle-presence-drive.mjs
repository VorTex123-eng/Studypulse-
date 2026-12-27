import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

// Two-client reproduction of Eghosa's video: guest joins by code, touches
// personal setup (whose Convex function is not synced live yet), admin
// clicks Encourage/Nudge. Membership, count and status must stay stable,
// and temporary-sync snapshots must never replace the Convex member list.
const out = '/home/hatch/workspace/your_files/studypulse-circle-presence';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], { env: { ...process.env, PORT: '3231' }, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',
  args: ['--no-sandbox'],
});
const checks = [];
const check = (name, ok) => { checks.push([name, Boolean(ok)]); if (!ok) throw new Error(name); console.log('ok -', name); };

const state = {
  circle: {
    id: 'circle1', code: 'Z2SYNX', name: 'ICT', course: 'CHM101', topic: 'Atomic Theory',
    sharedTargetMinutes: 25, intensity: 'steady', capacity: 12, pinnedAnnouncement: '',
    ownerId: 'admin', startTogetherAt: null, startTogetherBy: null, circleSessionId: null,
    circleSessionState: 'idle', circleSessionEndedAt: null, circleSessionEndedBy: null,
    updatedAt: Date.now(), streak: 0, createdAt: Date.now(),
    sharedMaterialText: '', sharedMaterialName: '', sharedMaterialBy: null,
    sharedMaterialAt: null, sharedMaterialState: 'never',
  },
  members: [
    { id: 'admin', name: 'Guest student', role: 'owner', isAdmin: true, muted: false, joinedAt: Date.now() - 60000, status: 'ready', topic: 'CCA topics', progress: 0, checkin: '', lastSeenAt: Date.now(), setup: null },
    { id: 'guest', name: 'Guest student', role: 'member', isAdmin: false, muted: false, joinedAt: Date.now(), status: 'idle', topic: 'Atomic Theory', progress: 0, checkin: '', lastSeenAt: Date.now(), setup: null },
  ],
  messages: [], activity: [], notifications: { admin: [], guest: [] },
};
let noteId = 0;
function circleData(userId) {
  return {
    circle: { ...state.circle },
    me: { id: userId, isAdmin: userId === 'admin', muted: false, setup: null },
    members: state.members.map(m => ({ ...m, lastSeenAt: Date.now() })),
    messages: [...state.messages], resources: [], activity: [...state.activity],
    notifications: [...state.notifications[userId]], reactionCounts: [], blockedIds: [],
  };
}
const sockets = new Set();
function ts64(n) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b.toString('base64'); }
function sendTransition(socket, modifications) {
  const startVersion = { querySet: socket.qs, identity: 0, ts: ts64(socket.ts) };
  socket.qs = socket.clientQs; socket.ts += 1;
  socket.ws.send(JSON.stringify({ type: 'Transition', startVersion, endVersion: { querySet: socket.qs, identity: 0, ts: ts64(socket.ts) }, modifications }));
}
function broadcast() {
  for (const socket of sockets) {
    if (socket.circleQueryId == null) continue;
    sendTransition(socket, [{ type: 'QueryUpdated', queryId: socket.circleQueryId, value: circleData(socket.userId), logLines: [], journal: null }]);
  }
}
function mockSocket(ws, fixedUser) {
  const socket = { ws, userId: fixedUser, qs: 0, clientQs: 0, ts: 0, circleQueryId: null };
  sockets.add(socket);
  ws.onMessage(raw => {
    let msg; try { msg = JSON.parse(String(raw)); } catch { return; }
    if (msg.type === 'ModifyQuerySet') {
      socket.clientQs = msg.newVersion;
      for (const mod of msg.modifications || []) {
        if (mod.type === 'Add') {
          const path = mod.udfPath || '';
          let value = null;
          if (path.includes('getCircle')) { socket.circleQueryId = mod.queryId; value = circleData(socket.userId); }
          else if (path.includes('getMyState')) value = { user: { name: 'Guest student' }, diagnostic: null, progress: null, sessions: [], materials: [] };
          sendTransition(socket, [{ type: 'QueryUpdated', queryId: mod.queryId, value, logLines: [], journal: null }]);
        } else if (mod.type === 'Remove' && socket.circleQueryId === mod.queryId) socket.circleQueryId = null;
      }
      return;
    }
    if (msg.type !== 'Mutation') return;
    const path = msg.udfPath || '';
    const args = Array.isArray(msg.args) ? (msg.args[0] || {}) : (msg.args || {});
    const userId = socket.userId;
    let result = {}; let changed = false; let error = null;
    if (path.includes('updateMyCircleSetup') || path.includes('endCircleSession') || path.includes('cancelStartTogether')) {
      // Exactly the live backend state: newer functions not synced yet.
      error = `Server Error\nCould not find public function for '${path.replace('/', ':')}'.`;
    } else if (path.includes('heartbeat')) {
      const member = state.members.find(m => m.id === userId);
      if (member) { member.status = args.status || member.status; member.progress = args.progress ?? member.progress; }
      result = { stale: false, code: state.circle.code, status: member?.status, progress: member?.progress || 0, topic: 'Atomic Theory', checkin: '', lastSeenAt: Date.now(), updatedAt: Date.now() };
      changed = true;
    } else if (path.includes('sendMessage')) {
      const from = state.members.find(m => m.id === userId)?.name || 'Student';
      state.messages.push({ id: `msg-${Date.now()}-${Math.random()}`, from, fromUserId: userId, kind: args.kind || 'chat', text: args.text, at: Date.now(), targetUserId: args.targetUserId || null });
      if (args.targetUserId && ['nudge', 'encourage'].includes(args.kind)) {
        state.notifications[args.targetUserId].unshift({ id: `note-${++noteId}`, from, fromUserId: userId, kind: args.kind, text: args.text, at: Date.now(), readAt: null });
      }
      result = { id: 'msg1' }; changed = true;
    } else if (path.includes('markNotification')) {
      for (const list of Object.values(state.notifications)) list.forEach(n => { n.readAt = Date.now(); });
      result = { read: true, count: 1 };
    }
    if (error) {
      ws.send(JSON.stringify({ type: 'MutationResponse', requestId: msg.requestId, success: false, result: error, logLines: [] }));
    } else {
      ws.send(JSON.stringify({ type: 'MutationResponse', requestId: msg.requestId, success: true, result, ts: ts64(socket.ts + 1), logLines: [] }));
    }
    sendTransition(socket, []);
    if (changed) setTimeout(broadcast, 30);
  });
  ws.onClose(() => sockets.delete(socket));
}

async function seed(context) {
  const page = await context.newPage();
  page.on('dialog', d => d.accept());
  await page.goto('http://localhost:3231/index.html');
  await page.evaluate(() => {
    localStorage.setItem('studypulse-v2', JSON.stringify({
      profile: { name: 'Guest student', email: '', guest: true }, lastProfileName: 'Guest student', onboarded: true,
      course: 'CHM101', topic: 'Atomic Theory', circleCode: 'Z2SYNX', joined: true,
      circleName: 'ICT', diagnosticSavedAt: Date.now(),
      plan: { minutes: 25, intensity: 'steady', difficultyStart: 1, why: ['Personal plan.'] },
      materialText: 'Atomic radius decreases across a period because effective nuclear charge rises while shielding changes slowly. '.repeat(4),
      materialName: 'Notes', aiConsent: true, energy: 3,
      circlePersonal: { minutes: 25, energy: 3, intensity: 'steady', materialChoice: 'mine', materialText: '', materialName: '', materialSource: '' },
    }));
    localStorage.removeItem('studypulse-session-runtime');
  });
  return page;
}

try {
  const adminContext = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const guestContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  for (const context of [adminContext, guestContext]) {
    // Poison fallback: temporary sync room only knows the caller.
    await context.route('**/api/circle**', async route => {
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({
        code: 'Z2SYNX',
        members: [{ id: 'local-only', name: 'Guest student', topic: 'Atomic Theory', progress: 0, status: 'ready', checkin: '', lastSeen: Date.now(), online: true }],
        messages: [], resources: [],
      }) });
    });
    await context.route('**/api/ai', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ mode: 'gemini', text: 'ok' }) }));
  }
  await adminContext.routeWebSocket(/\/api\/.*\/sync/, ws => mockSocket(ws, 'admin'));
  await guestContext.routeWebSocket(/\/api\/.*\/sync/, ws => mockSocket(ws, 'guest'));
  const errors = [];
  const admin = await seed(adminContext);
  const guest = await seed(guestContext);
  admin.on('pageerror', e => errors.push(`admin: ${e.message}`));
  guest.on('pageerror', e => errors.push(`guest: ${e.message}`));
  await admin.goto('http://localhost:3231/circle.html');
  await guest.goto('http://localhost:3231/circle.html');
  await admin.getByText('2/12 members').waitFor({ timeout: 10000 });
  await guest.getByText('2/12 members').waitFor({ timeout: 10000 });
  check('join shows 2/12 on admin mobile and guest desktop', true);
  check('guest is ready not idle on admin side', !(await admin.locator('.circle-members-card').textContent()).includes('idle'));
  check('guest self is ready not idle', !(await guest.locator('.circle-members-card').textContent()).includes('idle'));

  // The poison step from the video: personal setup hits the unsynced function.
  await guest.getByRole('button', { name: 'deep', exact: true }).click();
  await guest.waitForTimeout(600);
  check('personal setup sync message is honest', (await guest.textContent('body')).includes('Circle sync is unavailable until the updated backend is synced'));
  check('count still 2/12 after personal setup', (await guest.textContent('body')).includes('2/12 members'));

  // Admin encourages and nudges; member must not disappear on either side.
  await admin.locator('.circle-members-card').scrollIntoViewIfNeeded();
  await admin.getByRole('button', { name: 'Encourage' }).first().click();
  await guest.getByText(/keep going\. You are close/).first().waitFor({ timeout: 10000 });
  check('encouragement island reached guest', true);
  await admin.waitForTimeout(800);
  check('guest still present on admin after Encourage', (await admin.textContent('body')).includes('2/12 members')
    && await admin.locator('.circle-members-card .member').count() === 2);
  await admin.getByRole('button', { name: 'Nudge' }).first().click();
  await guest.getByText(/still with us/).first().waitFor({ timeout: 10000 });
  check('nudge island reached guest', true);

  // Guest messages everyone; admin still sees both members.
  await guest.locator('#circle-checkin').fill('In. Phone on silent.');
  await guest.waitForTimeout(400);

  // Sample both pages for flicker across heartbeat cycles.
  let flicker = 0;
  for (let i = 0; i < 16; i++) {
    const a = await admin.textContent('body');
    const g = await guest.textContent('body');
    if (!a.includes('2/12 members') || !g.includes('2/12 members')) flicker++;
    if (a.includes('1/12 members') || g.includes('1/12 members')) flicker++;
    await admin.waitForTimeout(500);
  }
  check('no count flicker over 8 seconds', flicker === 0);
  check('statuses stay ready', !(await admin.locator('.circle-members-card').textContent()).includes('idle')
    && !(await guest.locator('.circle-members-card').textContent()).includes('idle'));
  check('no page errors', errors.length === 0);
  if (errors.length) console.log(errors);

  await admin.locator('.circle-members-card').scrollIntoViewIfNeeded();
  await admin.screenshot({ path: `${out}/admin-mobile-stable.png` });
  await guest.locator('.circle-members-card').scrollIntoViewIfNeeded();
  await guest.screenshot({ path: `${out}/guest-desktop-stable.png` });
  console.log(`PASS ${checks.length}/${checks.length}`);
} finally {
  await browser.close();
  srv.kill();
}
