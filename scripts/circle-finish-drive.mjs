import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

const out = '/home/hatch/workspace/your_files/studypulse-circle-finish';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], { env: { ...process.env, PORT: '3227' }, stdio: 'ignore' });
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
    updatedAt: Date.now(), streak: 0, createdAt: Date.now(), sharedMaterialText: '', sharedMaterialName: '', sharedMaterialBy: null, sharedMaterialAt: null, sharedMaterialState: 'never',
  },
  members: [
    { id: 'ada', name: 'Ada', role: 'owner', isAdmin: true, muted: false, joinedAt: Date.now(), status: 'ready', topic: 'Atomic Theory', progress: 0, checkin: '', lastSeenAt: Date.now(), setup: { minutes: 40, energy: 5, intensity: 'deep', materialChoice: 'mine', updatedAt: Date.now() } },
    { id: 'tunde', name: 'Tunde', role: 'member', isAdmin: false, muted: false, joinedAt: Date.now(), status: 'ready', topic: 'Atomic Theory', progress: 0, checkin: '', lastSeenAt: Date.now(), setup: { minutes: 15, energy: 2, intensity: 'gentle', materialChoice: 'mine', updatedAt: Date.now() } },
  ],
  messages: [], activity: [], notifications: { ada: [], tunde: [] },
};
let noteId = 0;
const completedIds = new Set();
const dialogs = [];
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
    me: { id: userId, isAdmin: userId === 'ada', muted: false, setup: state.members.find(m=>m.id===userId)?.setup || null }, deleted: state.deleted && userId !== 'ada',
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
function broadcast() { for (const socket of sockets) sendCircleTransition(socket); }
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
    } else if (path.includes('updateMyCircleSetup')) {
      const member = state.members.find(m => m.id === userId);
      if (member) member.setup = { minutes: args.minutes, energy: args.energy, intensity: args.intensity, materialChoice: args.materialChoice, updatedAt: Date.now() };
      result = { setup: member?.setup }; changed = true;
    } else if (path.includes('sendMessage')) {
      const from = state.members.find(m=>m.id===userId)?.name || 'Student';
      const msg = { id: `msg-${Date.now()}-${Math.random()}`, from, fromUserId: userId, kind: args.kind || 'chat', text: args.text, at: Date.now(), targetUserId: args.targetUserId || null };
      state.messages.push(msg);
      if (args.targetUserId && ['nudge','encourage'].includes(args.kind)) {
        state.notifications[args.targetUserId].unshift({ id: `note-${++noteId}`, from, fromUserId: userId, kind: args.kind, text: args.text, at: Date.now(), readAt: null });
      }
      state.activity.push({ id: `act-${Date.now()}`, from, fromUserId: userId, kind: args.kind || 'chat', text: args.text, at: Date.now(), reactions: [] });
      result = { id: msg.id }; changed = true;
    } else if (path.includes('updateCircleSettings')) {
      Object.assign(state.circle, {
        name: args.name, course: args.course, topic: args.topic,
        sharedTargetMinutes: args.sharedTargetMinutes, intensity: args.intensity,
        capacity: args.capacity, pinnedAnnouncement: args.pinnedAnnouncement, updatedAt: Date.now(),
        sharedMaterialText: args.shareMaterial ? args.sharedMaterialText : '',
        sharedMaterialName: args.shareMaterial ? args.sharedMaterialName : '',
        sharedMaterialBy: args.shareMaterial ? userId : null,
        sharedMaterialAt: args.shareMaterial ? Date.now() : null,
        sharedMaterialState: args.shareMaterial ? 'shared' : 'off',
      });
      if (args.shareMaterial) notify(userId, 'material-shared', 'Ada shared material for the circle session.');
      result = { ...state.circle }; changed = true;
    } else if (path.includes('completeSession')) {
      const member = state.members.find(m => m.id === userId);
      if (completedIds.has(args.clientSessionId)) {
        result = { id: args.clientSessionId, duplicate: true, allFinished: state.members.every(m => m.status === 'finished'), circleSessionEnded: false };
      } else {
        completedIds.add(args.clientSessionId);
        if (member) { member.status = 'finished'; member.progress = 100; }
        const name = member?.name || 'A student';
        state.messages.push({ id: `msg-${Date.now()}`, from: name, fromUserId: userId, kind: 'done', text: `${name} finished their session.`, at: Date.now(), targetUserId: null });
        notify(userId, 'session-finished', `${name} finished their session.`);
        result = { id: args.clientSessionId, duplicate: false, allFinished: state.members.every(m => m.status === 'finished'), circleSessionEnded: false }; changed = true;
      }
    } else if (path.includes('leaveCircle')) {
      notify(userId, 'member-left', `${state.members.find(m=>m.id===userId)?.name || 'A student'} left the circle.`);
      state.members = state.members.filter(m => m.id !== userId);
      result = { left: true }; changed = true;
    } else if (path.includes('deleteCircle')) {
      notify(userId, 'circle-deleted', 'Ada deleted this circle.');
      state.deleted = true; state.members = state.members.filter(m=>m.id===userId);
      result = { deleted: true }; changed = true;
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
  page.on('dialog', dialog => { dialogs.push(dialog.message()); dialog.accept(); });
  await page.goto('http://localhost:3227/index.html');
  await page.evaluate(({ name, minutes }) => {
    localStorage.setItem('studypulse-v2', JSON.stringify({
      profile: { name, email: '', guest: true }, lastProfileName: name, onboarded: true,
      course: 'CHM101', topic: 'Atomic Theory', circleCode: 'LIFE12', joined: true,
      circleName: 'CHM101 Circle', diagnosticSavedAt: Date.now(),
      plan: { minutes, intensity: name === 'Ada' ? 'deep' : 'gentle', difficultyStart: 1, why: ['Personal plan.'] },
      materialText: ('Atomic radius decreases across a period because effective nuclear charge rises while shielding changes slowly. Ionisation energy generally rises across a period with dips from sublevel and paired electron repulsion. ').repeat(3), materialName: name === 'Ada' ? 'Periodicity notes' : 'Tunde notes', aiConsent: true, energy: name === 'Ada' ? 5 : 2, circlePersonal: { minutes: name === 'Ada' ? 40 : 15, energy: name === 'Ada' ? 5 : 2, intensity: name === 'Ada' ? 'deep' : 'gentle', materialChoice: 'mine', materialText: '', materialName: '', materialSource: '' },
    }));
    localStorage.removeItem('studypulse-session-runtime');
  }, { name, minutes });
  return page;
}

try {
  const adaContext = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const tundeContext = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  for (const context of [adaContext, tundeContext]) {
    await context.route('**/api/ai', async route => {
      const body = route.request().postDataJSON();
      const data = body.task === 'practice'
        ? { mode: 'gemini', question: { q: 'Why does atomic radius decrease across a period?', options: ['Effective nuclear charge rises', 'Shielding rises sharply', 'Electrons leave the atom', 'Protons disappear'], answer: 0, why: 'The stronger pull draws electrons closer.' } }
        : body.task === 'reflection'
          ? { mode: 'gemini', analysis: 'You named the key trend.', nextFocus: 'Ionisation dips', encouragement: 'Keep going.' }
          : { mode: 'gemini', text: 'Effective nuclear charge rises across the period, so the outer electrons are pulled closer and radius falls.', trap: 'Shielding does not rise sharply across one period.' };
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
    });
  }
  await adaContext.routeWebSocket(/\/api\/.*\/sync/, ws => mockSocket(ws, 'ada'));
  await tundeContext.routeWebSocket(/\/api\/.*\/sync/, ws => mockSocket(ws, 'tunde'));
  const errors = [];
  const ada = await seed(adaContext, 'Ada', 10);
  const tunde = await seed(tundeContext, 'Tunde', 20);
  ada.on('pageerror', e => errors.push(`Ada: ${e.message}`));
  tunde.on('pageerror', e => errors.push(`Tunde: ${e.message}`));
  await ada.waitForTimeout(900); await tunde.waitForTimeout(900);
  await ada.goto('http://localhost:3227/circle.html'); await tunde.goto('http://localhost:3227/circle.html');
  await ada.getByRole('button', { name: 'Start together in 10s' }).first().waitFor({ timeout: 10000 });
  await tunde.getByText('Waiting for the admin to start together').waitFor({ timeout: 10000 });
  check('only admin sees Start together', await tunde.getByRole('button', { name: 'Start together in 10s' }).count() === 0);

  check('personal setup visible before start', (await tunde.textContent('body')).includes('Before the admin starts'));
  await tunde.getByRole('radio', { name: /Use admin material/ }).click();
  await tunde.getByText(/Admin has not shared material yet/).first().waitFor({ timeout: 10000 });
  check('admin choice before sharing has one precise state', await tunde.locator('.circle-material-status').count() === 1
    && !(await tunde.textContent('body')).includes('No material chosen for this session')
    && state.members.find(m=>m.id==='tunde').setup.materialChoice === 'admin');
  await tunde.locator('#circle-personal-setup').scrollIntoViewIfNeeded();
  await tunde.screenshot({ path: `${out}/admin-not-shared-mobile.png` });
  await ada.getByLabel(/Topic/).first().fill('Periodicity');
  await ada.getByLabel(/Shared target minutes/).fill('35');
  await ada.getByLabel(/Shared intensity/).selectOption('deep');
  await ada.getByLabel(/Share my saved material/).check();
  await ada.getByRole('button', { name: 'Save settings' }).click();
  await tunde.getByText('35 min · deep').waitFor({ timeout: 10000 });
  await tunde.getByText(/Periodicity notes/).first().waitFor({ timeout: 10000 });
  check('shared settings and admin material follow realtime', (await tunde.textContent('body')).includes('Use admin material'));
  check('same admin choice becomes ready realtime', await tunde.locator('.circle-material-status').count() === 0);
  await tunde.getByRole('button', { name: '15 min' }).first().click();
  await ada.waitForTimeout(500);
  check('personal setup syncs without changing admin setup', state.members.find(m=>m.id==='tunde').setup.materialChoice === 'admin'
    && state.members.find(m=>m.id==='ada').setup.minutes === 40);
  await ada.locator('#circle-personal-setup').scrollIntoViewIfNeeded(); await tunde.locator('#circle-personal-setup').scrollIntoViewIfNeeded(); await ada.waitForTimeout(400); await tunde.waitForTimeout(400);
  await ada.screenshot({ path: `${out}/setup-admin-mobile.png` });
  await tunde.screenshot({ path: `${out}/setup-member-mobile.png` });

  await ada.getByRole('button', { name: 'Start together in 10s' }).first().click();
  await Promise.all([
    ada.locator('.circle-countdown-overlay').waitFor({ timeout: 10000 }),
    tunde.locator('.circle-countdown-overlay').waitFor({ timeout: 10000 }),
  ]);
  check('countdown shows on both screens', true);
  check('member cannot cancel countdown', await tunde.getByRole('button', { name: 'Cancel countdown' }).count() === 0);
  await ada.screenshot({ path: `${out}/countdown-admin-mobile.png` });
  await tunde.screenshot({ path: `${out}/countdown-member-mobile.png` });

  await Promise.all([
    ada.locator('#circle-session-workspace').waitFor({ timeout: 15000 }),
    tunde.locator('#circle-session-workspace').waitFor({ timeout: 15000 }),
  ]);
  check('both transition inside circle.html at zero', ada.url().includes('circle.html') && tunde.url().includes('circle.html'));
  check('setup view replaced by session view', await tunde.locator('[data-circle-view="session"]').count() === 1
    && await tunde.locator('#circle-personal-setup').count() === 0
    && await tunde.locator('#circle-setup').count() === 0
    && await tunde.locator('.circle-hero').isHidden());
  check('session heading receives focus', await tunde.evaluate(() => document.activeElement?.textContent.includes('Read together')));
  const buttonStyles = await tunde.evaluate(() => [...document.querySelectorAll('.circle-session-actions .btn')].map(b => ({text:b.textContent.trim(),color:getComputedStyle(b).color,bg:getComputedStyle(b).backgroundColor,visible:b.offsetWidth>0&&b.offsetHeight>0})));
  check('dark session buttons labelled and readable', ['Pause','Finish circle session'].every(label => buttonStyles.some(b=>b.text===label&&b.visible&&b.color!==b.bg)));
  await tunde.locator('#circle-session-workspace').scrollIntoViewIfNeeded(); await tunde.waitForTimeout(500);
  await tunde.screenshot({ path: `${out}/session-top-mobile.png` });
  const adaBody = await ada.textContent('body');
  const tundeBody = await tunde.textContent('body');
  check('circle workspace has read practice reflect live circle', ['Read the chosen material','Prove it to yourself','Leave a trail','Presence, nudges and check-ins'].every(x => tundeBody.includes(x)));
  check('personal timers differ', /39:5\d|40:00/.test(adaBody) && /14:5\d|15:00/.test(tundeBody));
  check('member uses admin material label', tundeBody.includes('Periodicity notes'));
  await tunde.getByLabel(/Stuck\? Type/).fill('Why does radius fall across a period?');
  await tunde.getByRole('button', { name: 'Explain this' }).click();
  await tunde.getByText(/outer electrons are pulled closer/).first().waitFor({ timeout: 10000 });
  await tunde.getByRole('button', { name: 'Effective nuclear charge rises' }).click();
  await tunde.getByText(/Correct/).first().waitFor({ timeout: 10000 });
  check('stuck and practice work from chosen material', true);
  await tunde.getByLabel(/Message everyone/).fill('I am in. Phone silent.');
  await tunde.getByRole('button', { name: 'Send to circle' }).click();
  await ada.getByText('I am in. Phone silent.').first().waitFor({ timeout: 10000 });
  await ada.getByRole('button', { name: 'Encourage' }).first().click();
  await tunde.locator('.notification-island').waitFor({ timeout: 10000 });
  check('messages and encourage island work inside circle session', true);
  await tunde.locator('#circle-session-workspace').scrollIntoViewIfNeeded(); await tunde.waitForTimeout(400);
  await tunde.screenshot({ path: `${out}/circle-session-member-mobile.png` });
  await ada.setViewportSize({ width: 1440, height: 1000 });
  await ada.locator('#circle-session-workspace').scrollIntoViewIfNeeded(); await ada.waitForTimeout(500);
  await ada.screenshot({ path: `${out}/circle-session-admin-desktop.png` });
  await ada.setViewportSize({ width: 412, height: 915 });

  await tunde.getByRole('button', { name: 'Finish circle session' }).first().click();
  await tunde.getByText('You finished. Stay with your people.').waitFor({ timeout: 10000 });
  check('finished member remains in circle workspace', tunde.url().includes('circle.html'));
  await ada.locator('.notification-island').waitFor({ timeout: 10000 });
  await ada.getByText(/Tunde finished/).first().waitFor({ timeout: 10000 });
  check('admin Dynamic Island notified member finished', true);
  await tunde.locator('#circle-completion-summary').waitFor({ timeout: 10000 });
  const tundeSummary = await tunde.locator('#circle-completion-summary').textContent();
  check('completion summary inside Circle Session with stats and choices',
    tundeSummary.includes('Session saved to Progress') && tundeSummary.includes('1/1')
    && tundeSummary.includes('100%') && tundeSummary.includes('still focusing'));
  check('summary buttons View progress Stay Leave present',
    await tunde.getByRole('button', { name: 'View progress' }).count() === 1
    && await tunde.getByRole('button', { name: 'Stay in circle' }).count() === 1
    && await tunde.getByRole('button', { name: 'Leave circle' }).count() >= 1);
  const tundeLocalAfterFinish = await tunde.evaluate(() => JSON.parse(localStorage.getItem('studypulse-v2')));
  check('finish saves progress once locally', tundeLocalAfterFinish.sessionsList.length === 1);
  await tunde.locator('#circle-completion-summary').scrollIntoViewIfNeeded(); await tunde.waitForTimeout(400);
  await tunde.screenshot({ path: `${out}/completion-summary-mobile.png` });
  await ada.screenshot({ path: `${out}/member-finished-mobile.png` });
  await tunde.getByRole('button', { name: 'Stay in circle' }).click();
  await tunde.waitForTimeout(500);
  check('Stay dismisses summary but remains in workspace seeing active admin',
    await tunde.locator('#circle-completion-summary').count() === 0
    && await tunde.locator('#circle-session-workspace').count() === 1
    && (await tunde.textContent('body')).includes('Ada'));
  await tunde.getByRole('button', { name: 'Encourage' }).first().click();
  await ada.getByText(/keep going/).first().waitFor({ timeout: 10000 });
  await tunde.getByLabel(/Message everyone/).fill('I finished. Staying with you.');
  await tunde.getByRole('button', { name: 'Send to circle' }).click();
  await ada.getByText('I finished. Staying with you.').first().waitFor({ timeout: 10000 });
  check('finished member can encourage and message active members', true);

  // Timer zero with empty reflection: prompt, no silent save or notify.
  await ada.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('studypulse-v2'));
    state.fuzzy = ''; state.reflection = '';
    localStorage.setItem('studypulse-v2', JSON.stringify(state));
    const runtime = JSON.parse(localStorage.getItem('studypulse-session-runtime'));
    runtime.timer = { endsAt: Date.now() - 1000, total: 2400, pausedLeft: null, sessionId: 'sess-ada-zero' };
    runtime.sessionActive = true; runtime.sessionMode = 'circle'; runtime.circleFinished = false;
    runtime.circleCompletion = null; runtime.circleTimeUpPrompt = false;
    localStorage.setItem('studypulse-session-runtime', JSON.stringify(runtime));
  });
  await ada.goto('http://localhost:3227/circle.html');
  await ada.locator('#circle-time-up').waitFor({ timeout: 10000 });
  const adaLocalAtZero = await ada.evaluate(() => JSON.parse(localStorage.getItem('studypulse-v2')));
  check('timer zero prompts Reflect or Finish and does not save silently',
    (await ada.locator('#circle-time-up').textContent()).includes('not saved to Progress yet')
    && adaLocalAtZero.sessionsList.length === 0
    && !completedIds.has('sess-ada-zero'));
  await ada.locator('#circle-time-up').scrollIntoViewIfNeeded(); await ada.waitForTimeout(400);
  await ada.screenshot({ path: `${out}/time-up-prompt-mobile.png` });
  await ada.getByLabel(/What still feels fuzzy/).fill('Ionisation dips');
  await ada.locator('#circle-time-up').getByRole('button', { name: 'Finish now' }).click();
  await ada.locator('#circle-completion-summary').waitFor({ timeout: 10000 });
  check('timer zero Finish now saves summary and all-finished state',
    (await ada.locator('#circle-completion-summary').textContent()).includes('Everyone finished')
    && completedIds.has('sess-ada-zero'));
  const adaLocalAfterZero = await ada.evaluate(() => JSON.parse(localStorage.getItem('studypulse-v2')));
  check('timer zero progress saved once', adaLocalAfterZero.sessionsList.filter(x => x.id === 'sess-ada-zero').length === 1);
  await tunde.locator('.notification-island').waitFor({ timeout: 10000 });
  await tunde.getByText(/Ada finished/).first().waitFor({ timeout: 10000 });
  check('other member Dynamic Island notified at timer zero finish', true);
  await ada.setViewportSize({ width: 1440, height: 1000 });
  await ada.locator('#circle-completion-summary').scrollIntoViewIfNeeded(); await ada.waitForTimeout(500);
  await ada.screenshot({ path: `${out}/completion-summary-desktop.png` });
  await ada.setViewportSize({ width: 412, height: 915 });

  await ada.getByRole('button', { name: 'End for everyone' }).click();
  await tunde.getByText(/Ada ended the circle session/).first().waitFor({ timeout: 10000 });
  await ada.waitForTimeout(700);
  check('admin end resets sitting but keeps group and code', (await ada.textContent('body')).includes('LIFE12')
    && await ada.getByRole('button', { name: 'Start together in 10s' }).count() >= 1
    && await ada.locator('#circle-session-workspace').count() === 0);
  check('ended member stays in ready circle', (await tunde.textContent('body')).includes('Waiting for the admin'));
  check('setup view returns after admin end', await tunde.locator('[data-circle-view="setup"]').count() === 1
    && await tunde.locator('#circle-personal-setup').count() === 1
    && await tunde.locator('#circle-session-workspace').count() === 0);
  await tunde.screenshot({ path: `${out}/session-ended-mobile.png` });

  await tunde.getByRole('button', { name: 'Leave circle' }).click();
  await tunde.getByRole('button', { name: 'Create a circle' }).waitFor({ timeout: 10000 });
  await ada.getByText(/Tunde left the circle/).first().waitFor({ timeout: 10000 });
  const local = await tunde.evaluate(() => JSON.parse(localStorage.getItem('studypulse-v2')));
  check('leave clears local active circle and notifies admin', local.joined === false && local.circleCode === '');
  check('no raw Convex error shown', !(await tunde.textContent('body')).includes('ConvexError'));

  // Rejoin through local state for delete terminal check.
  await tunde.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('studypulse-v2'));
    s.joined = true; s.circleCode = 'LIFE12';
    localStorage.setItem('studypulse-v2', JSON.stringify(s));
  });
  state.members.push({ id: 'tunde', name: 'Tunde', role: 'member', isAdmin: false, muted: false, joinedAt: Date.now(), status: 'ready', topic: 'Periodicity', progress: 0, checkin: '', lastSeenAt: Date.now(), setup: { minutes: 15, energy: 2, intensity: 'gentle', materialChoice: 'admin', updatedAt: Date.now() } });
  await tunde.goto('http://localhost:3227/circle.html');
  await tunde.getByText('Before the admin starts').waitFor({ timeout: 10000 });
  await ada.getByRole('button', { name: 'Delete circle' }).click();
  await tunde.locator('.notification-island').waitFor({ timeout: 10000 });
  await tunde.getByText(/Circle deleted|Ada deleted this circle/).first().waitFor({ timeout: 10000 });
  await tunde.getByRole('button', { name: 'Create a circle' }).waitFor({ timeout: 10000 });
  check('delete exits member with Dynamic Island notice', true);

  check('no horizontal overflow', await ada.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
    && await tunde.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  check('no page errors', errors.length === 0);
  if (errors.length) console.log(errors.join('\n'));
  console.log(checks.map(([name, ok]) => `${ok ? 'PASS' : 'FAIL'} ${name}`).join('\n'));
  console.log(`Circle finish drive: ${checks.filter(([, ok]) => ok).length}/${checks.length} pass`);
  await adaContext.close();
  await tundeContext.close();
} finally {
  await browser.close();
  srv.kill();
}
