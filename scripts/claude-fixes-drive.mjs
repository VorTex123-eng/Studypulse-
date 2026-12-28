import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

// Two-client drive for the Claude bug batch: diagnostic report merge,
// invite link, practice retry, reflection limits, StepHeader focus,
// honest encourage/chat/board failures, settings re-share guard,
// reset confirm, countdown solo protection, pending sync queue and
// circle time following the plan. Convex is mocked; AI is mocked.
const out = '/home/hatch/workspace/your_files/studypulse-claude-fixes';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], { env: { ...process.env, PORT: '3234' }, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',
  args: ['--no-sandbox'],
});
const checks = [];
const check = (name, ok) => { checks.push([name, Boolean(ok)]); if (!ok) throw new Error(name); console.log('ok -', name); };

const questions = Array.from({ length: 10 }, (_, i) => ({
  q: `Periodicity question ${i + 1}?`, options: ['A', 'B', 'C', 'D'], answer: i % 4,
  why: 'From the material.', focus: i < 3 ? 'Atomic radius' : 'Shielding',
}));
const report = { total: 10, correct: 7, score: 70, weakTopics: ['Atomic radius'], strongTopics: ['Shielding'], recommendation: 'standard', advice: 'Standard session.' };
const material = 'Atomic radius decreases across a period because effective nuclear charge rises while shielding changes slowly. '.repeat(3);

const store = {
  diag: null, circle: null, failMessage: false, failResource: false,
  calls: [], settingsArgs: [], completed: [], resources: [],
};
function serverState() {
  return {
    user: { id: 'guest1', name: 'Guest student', email: '', isGuest: true, account: false, createdAt: Date.now(), lastSeenAt: Date.now() },
    diagnostic: store.diag, progress: null, sessions: [], materials: [], circles: [],
  };
}
function circleView(code) {
  const base = {
    id: 'c1', code, name: 'CHM Circle', course: 'CHM101', topic: 'Periodicity',
    sharedTargetMinutes: 25, intensity: 'steady', capacity: 12, pinnedAnnouncement: '',
    ownerId: 'guest1', startTogetherAt: null, circleSessionState: 'idle',
    sharedMaterialText: '', sharedMaterialName: '', sharedMaterialState: 'never',
    createdAt: Date.now(), updatedAt: Date.now(), streak: 0,
  };
  return {
    circle: { ...base, ...(store.circle || {}) },
    me: { id: 'guest1', isAdmin: true, muted: false, setup: null },
    members: [
      { id: 'guest1', name: 'Guest student', role: 'owner', isAdmin: true, status: 'ready', topic: 'Periodicity', progress: 0, checkin: '', lastSeenAt: Date.now(), setup: null },
      { id: 'peer1', name: 'Tunde', role: 'member', isAdmin: false, status: 'ready', topic: 'Periodicity', progress: 0, checkin: '', lastSeenAt: Date.now(), setup: null },
    ],
    messages: [], resources: store.resources, activity: [], notifications: [], reactionCounts: [], blockedIds: [],
  };
}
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
        const args = Array.isArray(mod.args) ? (mod.args[0] || {}) : (mod.args || {});
        let value = null;
        if (path.includes('getMyState')) value = serverState();
        else if (path.includes('getCircle')) value = circleView(args.code || 'JOIN12');
        sendTransition([{ type: 'QueryUpdated', queryId: mod.queryId, value, logLines: [], journal: null }]);
      }
      return;
    }
    if (msg.type !== 'Mutation' && msg.type !== 'Action') return;
    const path = msg.udfPath || '';
    const args = Array.isArray(msg.args) ? (msg.args[0] || {}) : (msg.args || {});
    store.calls.push(path);
    let result = {}; let error = null;
    if (path.includes('sendMessage')) {
      if (store.failMessage) error = 'Message could not send';
      else result = { id: 'm1', createdAt: Date.now() };
    } else if (path.includes('addResource')) {
      if (store.failResource) error = 'Board could not save';
      else {
        const item = { id: `res-${store.resources.length + 1}`, kind: args.kind, title: args.title, topic: args.topic, by: 'Guest student', helpfulCount: 0, resolved: false };
        store.resources = [item, ...store.resources];
        result = { id: item.id, createdAt: Date.now() };
      }
    } else if (path.includes('updateCircleSettings')) {
      store.settingsArgs.push(args);
      result = { updatedAt: Date.now() };
    } else if (path.includes('saveDiagnostic')) {
      result = { diagnosticId: 'd1', materialId: 'mat1', savedAt: Date.now() + 5000 };
    } else if (path.includes('completeSession')) {
      store.completed.push(args);
      result = { id: 's1', duplicate: false, allFinished: false };
    } else if (path.includes('joinCircle')) result = { joined: true, code: args.code };
    else if (path.includes('heartbeat')) result = { stale: false, code: args.code, status: 'ready', progress: 0 };
    else if (path.includes('logout')) result = { loggedOut: true };
    const responseType = msg.type === 'Action' ? 'ActionResponse' : 'MutationResponse';
    if (error) ws.send(JSON.stringify({ type: responseType, requestId: msg.requestId, success: false, result: `Server Error\nUncaught ConvexError: ${error}`, logLines: [] }));
    else ws.send(JSON.stringify({ type: responseType, requestId: msg.requestId, success: true, result, ts: ts64(socket.ts + 1), logLines: [] }));
    sendTransition([]);
  });
}

let failPractice = 0;
async function wire(context) {
  await context.routeWebSocket(/\/api\/.*\/sync/, ws => mockSocket(ws));
  await context.route('**/api/circle**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ members: [], messages: [], resources: [] }) }));
  await context.route('**/api/ai', async route => {
    let body = {}; try { body = route.request().postDataJSON(); } catch {}
    if (body.task === 'practice' && failPractice > 0) {
      failPractice -= 1;
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ mode: 'local-fallback', reason: 'provider unavailable', code: 'provider-unavailable' }) });
    }
    if (body.task === 'practice') {
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ mode: 'gemini', question: { q: 'Why does atomic radius fall across a period?', options: ['Nuclear charge rises', 'Shielding rises', 'Mass falls', 'Electrons vanish'], answer: 0, why: 'Effective nuclear charge rises.', focus: 'Atomic radius' } }) });
    }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ mode: 'gemini', text: 'Atomic radius falls as nuclear charge rises.', trap: '' }) });
  });
}

function guestState(patch = {}) {
  return {
    profile: { name: 'Guest student', email: '', guest: true, account: false },
    lastProfileName: 'Guest student', lastProfileEmail: '', onboarded: true,
    course: 'CHM101', topic: 'Periodicity', circleCode: '', joined: false,
    diagnosticSavedAt: Date.now() - 60000,
    plan: { minutes: 40, intensity: 'steady', difficultyStart: 1, gapFocus: 'weak parts', recovery: null, why: ['Fits today.'], topic: 'Periodicity', style: 'worked-example', burnoutRisk: 'low' },
    materialText: material, materialName: 'Periodicity notes', materialSource: 'paste',
    aiConsent: true, energy: 3, sessionsList: [], resources: [],
    circlePersonal: { minutes: null, minutesChosen: false, energy: 3, intensity: 'steady', materialChoice: 'mine', materialText: '', materialName: '', materialSource: '' },
    ...patch,
  };
}
async function seed(page, state, extra = {}) {
  await page.goto('http://localhost:3234/index.html').catch(() => {});
  await page.waitForTimeout(900);
  await page.evaluate(({ state, extra }) => {
    localStorage.setItem('studypulse-v2', JSON.stringify(state));
    localStorage.removeItem('studypulse-session-runtime');
    localStorage.removeItem('studypulse-account-session-v1');
    if (extra.pendingSync) localStorage.setItem('studypulse-pending-sync-v1', JSON.stringify(extra.pendingSync));
    else localStorage.removeItem('studypulse-pending-sync-v1');
    if (extra.runtime) localStorage.setItem('studypulse-session-runtime', JSON.stringify(extra.runtime));
    if (extra.guestIdentity) localStorage.setItem('studypulse-guest-identity-v1', JSON.stringify(extra.guestIdentity));
  }, { state, extra });
}

try {
  const phone = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await wire(phone); await wire(desktop);
  const errors = [];
  const page = await phone.newPage();
  let dialogAction = 'accept';
  page.on('dialog', d => dialogAction === 'accept' ? d.accept() : d.dismiss());
  page.on('pageerror', e => errors.push(`phone: ${e.message}`));

  // 1. Diagnostic report survives merge with the just-saved server copy.
  const answers = Object.fromEntries(questions.map((q, i) => [String(i), q.answer]));
  store.diag = {
    course: 'CHM101', topic: 'Periodicity', customTopic: '', style: 'worked-example',
    confidence: 3, energy: 3, sleep: 7, stress: 2, timeAvailable: 30, calendar: '',
    answers, scoreBefore: 70, savedAt: Date.now() + 60000,
  };
  await seed(page, guestState({
    aiDiagnostic: questions, aiDiagnosticMode: '10 AI questions from your material',
    diagAnswers: answers, diagSubmittedAt: Date.now() - 30000, diagReport: report,
  }));
  await page.goto('http://localhost:3234/diagnostic.html');
  await page.waitForTimeout(1800);
  const diagText = await page.textContent('body');
  check('diagnostic report survives server merge', diagText.includes('Atomic radius') && diagText.includes('7'));
  await page.screenshot({ path: `${out}/diagnostic-report-mobile.png` });
  store.diag = null;

  // 4 + 8 + 5. Practice failure retry, reflection limits, StepHeader focus.
  failPractice = 1;
  await seed(page, guestState());
  await page.goto('http://localhost:3234/session.html');
  await page.locator('#session-step-2 .session-step-head').click();
  await page.getByRole('button', { name: 'Try again' }).waitFor({ timeout: 12000 });
  check('practice failure shows error and Try again, not stuck loading', true);
  await page.screenshot({ path: `${out}/practice-retry-mobile.png` });
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByText('Why does atomic radius fall').waitFor({ timeout: 12000 });
  check('practice retry loads a question', true);
  await page.locator('#session-step-3 .session-step-head').click();
  await page.locator('#session-fuzzy').fill('x'.repeat(700));
  const fuzzyLen = await page.locator('#session-fuzzy').evaluate(el => el.value.length);
  check('fuzzy box clamps at 500 with counter', fuzzyLen === 500 && (await page.textContent('body')).includes('500/500'));
  const header = page.locator('#session-step-2 .session-step-head');
  await header.focus();
  await page.waitForTimeout(2300);
  const focusKept = await page.evaluate(() => document.activeElement?.classList.contains('session-step-head'));
  check('StepHeader keeps keyboard focus across timer ticks', focusKept);

  // 12. Circle time follows the 40 minute plan, not preset 25.
  store.circle = null;
  await seed(page, guestState({ circleCode: 'JOIN12', joined: true, circleName: 'CHM Circle' }));
  await page.goto('http://localhost:3234/circle.html');
  await page.waitForTimeout(1600);
  const circleText = await page.textContent('body');
  check('circle your time follows plan minutes', circleText.includes('40 min'));

  // 11 + 10 desktop: honest encourage/chat, ask circle board, settings guard.
  const desk = await desktop.newPage();
  desk.on('dialog', d => d.accept());
  desk.on('pageerror', e => errors.push(`desktop: ${e.message}`));
  store.circle = { sharedMaterialText: 'Old shared notes. '.repeat(10), sharedMaterialName: 'Old notes', sharedMaterialState: 'shared' };
  await seed(desk, guestState({ circleCode: 'JOIN12', joined: true, circleName: 'CHM Circle' }));
  await desk.goto('http://localhost:3234/circle.html');
  await desk.waitForTimeout(1600);
  store.failMessage = true;
  await desk.getByRole('button', { name: 'Encourage' }).first().click();
  await desk.getByText(/Encouragement could not send/).waitFor({ timeout: 8000 });
  check('failed encourage does not claim sent', !(await desk.textContent('body')).includes('Encouragement sent to'));
  await desk.locator('#circle-message').fill('Still with us?');
  await desk.getByRole('button', { name: 'Send check-in' }).click();
  await desk.waitForTimeout(600);
  check('failed chat keeps its text', (await desk.locator('#circle-message').inputValue()) === 'Still with us?');
  store.failMessage = false;
  await desk.getByRole('button', { name: 'Encourage' }).first().click();
  await desk.getByText(/Encouragement sent to Tunde/).waitFor({ timeout: 8000 });
  check('successful encourage claims sent only after success', true);
  await desk.getByRole('button', { name: 'Send check-in' }).click();
  await desk.waitForTimeout(600);
  check('successful chat clears the box', (await desk.locator('#circle-message').inputValue()) === '');

  // 9. Name-only settings save sends no material; replace tick sends it.
  store.settingsArgs = [];
  const nameInput = desk.locator('.circle-admin-form label').first().locator('input');
  await nameInput.fill('Renamed circle');
  await desk.getByRole('button', { name: 'Save settings' }).click();
  await desk.waitForTimeout(800);
  check('name-only save does not reshare material',
    store.settingsArgs.length === 1 && !('sharedMaterialText' in store.settingsArgs[0]) && !('shareMaterial' in store.settingsArgs[0]));
  await desk.getByText(/Replace the shared copy/).waitFor({ timeout: 8000 });
  await desk.locator('.circle-admin-form .circle-share-material input[type="checkbox"]').last().check();
  await desk.getByRole('button', { name: 'Save settings' }).click();
  await desk.waitForTimeout(800);
  check('explicit replace sends current material',
    store.settingsArgs.length === 2 && String(store.settingsArgs[1].sharedMaterialText || '').includes('Atomic radius'));
  await desk.screenshot({ path: `${out}/circle-settings-desktop.png` });
  store.circle = null;

  // 10. Ask the circle posts a board resource other members can see.
  await seed(desk, guestState({ circleCode: 'JOIN12', joined: true }));
  await desk.goto('http://localhost:3234/board.html');
  await desk.waitForTimeout(1400);
  store.failResource = true;
  await desk.locator('#board-stuck').fill('Shielding versus nuclear charge');
  await desk.locator('#board-add .board-inline-btn').first().click();
  await desk.getByText(/Could not post to the board/).waitFor({ timeout: 8000 });
  check('failed ask keeps stuck text', (await desk.locator('#board-stuck').inputValue()).includes('Shielding'));
  store.failResource = false;
  await desk.locator('#board-add .board-inline-btn').first().click();
  await desk.getByText(/Posted to the board/).waitFor({ timeout: 8000 });
  check('ask circle creates board resource', store.resources.some(r => r.kind === 'stuck' && r.title.includes('Shielding')));
  await desk.screenshot({ path: `${out}/board-ask-desktop.png` });

  // 2. Invite link survives sign-in and auto-joins.
  const inviteCtx = await browser.newContext({ viewport: { width: 412, height: 915 } });
  await wire(inviteCtx);
  const invite = await inviteCtx.newPage();
  invite.on('dialog', d => d.accept());
  invite.on('pageerror', e => errors.push(`invite: ${e.message}`));
  await invite.goto('http://localhost:3234/circle.html?join=JOIN12');
  await invite.waitForURL(/account\.html\?mode=create/, { timeout: 10000 });
  const pending = await invite.evaluate(() => sessionStorage.getItem('studypulse-pending-join-v1'));
  check('invite code kept through account-page redirect', pending === 'JOIN12');
  await invite.getByRole('button', { name: 'Continue as guest' }).first().click();
  await invite.waitForURL(/circle\.html/, { timeout: 10000 });
  await invite.waitForFunction(() => {
    const state = JSON.parse(localStorage.getItem('studypulse-v2') || '{}');
    return state.joined === true && state.circleCode === 'JOIN12';
  }, null, { timeout: 10000 });
  await invite.waitForLoadState('load'); await invite.waitForTimeout(1500);
  const inviteState = await invite.evaluate(() => JSON.parse(localStorage.getItem('studypulse-v2')));
  check('guest entry auto-joins invited circle', inviteState.joined === true && inviteState.circleCode === 'JOIN12');
  await invite.screenshot({ path: `${out}/invite-join-mobile.png` });
  await inviteCtx.close();

  // 7. Pending sync queue retries on load and empties after success.
  store.completed = [];
  await seed(page, guestState(), {
    pendingSync: [{ id: 'session:queued-1', path: 'study:completeSession', args: { clientSessionId: 'queued-1', course: 'CHM101', topic: 'Periodicity', minutes: 20, correct: 2, answered: 3, energy: 3, stress: 2, fuzzy: '', reflection: '', completedAt: Date.now() } }],
  });
  await page.goto('http://localhost:3234/today.html');
  await page.waitForTimeout(2200);
  const queueLeft = await page.evaluate(() => localStorage.getItem('studypulse-pending-sync-v1'));
  check('pending session sync retries on load and clears', store.completed.length === 1 && queueLeft === '[]');

  // 6. Countdown protects a running solo session (cancel keeps solo).
  store.circle = { startTogetherAt: Date.now() - 1000, circleSessionState: 'active', circleSessionId: 'sit-1' };
  dialogAction = 'dismiss';
  await seed(page, guestState({ circleCode: 'JOIN12', joined: true }), {
    runtime: { timer: { endsAt: Date.now() + 20 * 60000, total: 2400, pausedLeft: null, sessionId: 'solo-1' }, sessionActive: true, sessionMode: 'solo', circleFinished: false, circleCompletion: null, circleTimeUpPrompt: false, explain: '', explainMode: '', questionMode: '', question: null, picked: null, difficulty: 1, answered: [], correctCount: 0, explainKey: '', practiceKey: '' },
  });
  await page.goto('http://localhost:3234/session.html');
  await page.waitForTimeout(2200);
  const soloKept = await page.evaluate(() => JSON.parse(localStorage.getItem('studypulse-session-runtime') || '{}'));
  check('countdown cancel keeps solo session running', soloKept.sessionActive === true && soloKept.sessionMode === 'solo');
  store.circle = null;
  dialogAction = 'accept';

  // 3. Reset confirms first, then clears identity and data.
  await seed(page, guestState(), { guestIdentity: { guestId: 'guest_old', guestToken: 'old-token' } });
  await page.goto('http://localhost:3234/today.html');
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Open navigation menu' }).click();
  dialogAction = 'dismiss';
  await page.getByRole('button', { name: /Reset profile/ }).click();
  await page.waitForTimeout(1500);
  const keptAfterCancel = await page.evaluate(() => localStorage.getItem('studypulse-v2'));
  check('reset cancel keeps data', Boolean(keptAfterCancel));
  dialogAction = 'accept';
  await page.getByRole('button', { name: /Reset profile/ }).click();
  await page.waitForURL(/index\.html/, { timeout: 10000 });
  const afterReset = await page.evaluate(() => ({
    state: localStorage.getItem('studypulse-v2'),
    identity: localStorage.getItem('studypulse-guest-identity-v1'),
  }));
  check('reset clears data and guest identity', !afterReset.identity && (!afterReset.state || !afterReset.state.includes('CHM101')));
  await page.screenshot({ path: `${out}/after-reset-mobile.png` });

  check('no page errors', errors.length === 0);
  if (errors.length) console.log(errors);
  console.log(`PASS ${checks.length}/${checks.length}`);
} finally {
  await browser.close();
  srv.kill();
}
