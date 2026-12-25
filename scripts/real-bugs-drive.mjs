import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

const out = '/home/hatch/workspace/your_files/studypulse-real-bugs';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], { env: { ...process.env, PORT: '3251' }, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch({ executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome', args: ['--no-sandbox'] });
const checks = [];
const check = (name, ok) => { checks.push(name); if (!ok) throw new Error(`FAIL: ${name}`); console.log('ok', name); };
const MATERIAL = 'Atomic theory material. Isotopes have the same atomic number and different mass numbers. Isobars have the same mass number. Atomic radius decreases across a period because nuclear charge increases and pulls electrons closer to the nucleus.';
const PLAN = { minutes: 10, intensity: 'gentle', gapFocus: 'consolidation', recovery: null, why: ['Test plan.'], topic: 'Atomic Theory', style: 'step-by-step', diagnosticScore: 70, recommendedIntensity: 'standard', difficultyStart: 2, burnoutRisk: 'steady' };
const STATE = {
  profile: { name: 'Guest student', email: '', guest: true }, lastProfileName: 'Guest student', onboarded: true,
  course: 'CHM101', topic: 'Atomic Theory', customTopic: '', style: 'step-by-step', confidence: 3, energy: 3, sleep: 7, stress: 2,
  timeAvailable: 30, calendar: '', materialText: MATERIAL, materialName: 'notes.pdf', materialSource: 'upload', aiConsent: true,
  diagAnswers: {}, plan: PLAN, diagnosticSavedAt: Date.now(), sessionsList: [], resources: [], boardMarks: {}, pendingBoardMarks: [],
};
try {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/ai', async route => {
    const body = JSON.parse(route.request().postData() || '{}');
    const replies = {
      explain: { mode: 'gemini', text: 'Isotopes share atomic number. Isobars share mass number.', trap: 'Mixing them up.' },
      practice: { mode: 'gemini', question: { q: 'Isotopes share what?', options: ['Atomic number', 'Mass number', 'Neutrons', 'Nothing'], answer: 0, why: 'Same atomic number.' } },
    };
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(replies[body.task] || { mode: 'local-fallback' }) });
  });
  await page.goto('http://localhost:3251/index.html');
  // Active session with answers + stale loading sentinel in runtime.
  await page.evaluate(({ state }) => {
    localStorage.clear();
    localStorage.setItem('studypulse-v2', JSON.stringify(state));
    localStorage.setItem('studypulse-session-runtime', JSON.stringify({
      timer: { endsAt: Date.now() + 8 * 60 * 1000, total: 600, pausedLeft: null }, sessionActive: true,
      explain: 'Loading your explanation…', explainMode: 'Loading', questionMode: 'AI practice from your material',
      question: { q: 'Isotopes share what?', options: ['Atomic number', 'Mass number', 'Neutrons', 'Nothing'], answer: 0, why: 'Same atomic number.', d: 2 },
      picked: 0, difficulty: 3, answered: ['Isotopes share what?'], correctCount: 1, explainKey: 'stale', practiceKey: '',
    }));
  }, { state: STATE });
  await page.goto('http://localhost:3251/today.html');
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Continue session' }).first().click();
  await page.waitForURL('**/session.html');
  await page.waitForTimeout(1500);
  const body = await page.locator('body').innerText();
  check('resume keeps answered count', body.includes('Answered 1'));
  check('stale loading explanation retried and replaced', body.includes('Isotopes share atomic number') && !body.includes('Loading your explanation'));
  const runtime = await page.evaluate(() => JSON.parse(localStorage.getItem('studypulse-session-runtime')));
  check('runtime answers not reset', runtime.answered.length === 1 && runtime.correctCount === 1 && runtime.sessionActive);
  await page.screenshot({ path: `${out}/session-resumed-mobile.png` });

  // Finish under 1 minute, 0 questions: confirm dialog, dismiss keeps session.
  await page.evaluate(({ state }) => {
    localStorage.setItem('studypulse-v2', JSON.stringify(state));
    localStorage.setItem('studypulse-session-runtime', JSON.stringify({
      timer: { endsAt: Date.now() + 590 * 1000, total: 600, pausedLeft: null }, sessionActive: true,
      explain: 'Ready.', explainMode: 'AI explanation from your material', question: null, picked: null,
      difficulty: 2, answered: [], correctCount: 0, explainKey: '', practiceKey: '',
    }));
  }, { state: STATE });
  await page.goto('http://localhost:3251/session.html');
  await page.waitForTimeout(1200);
  let dialogSeen = '';
  page.once('dialog', async d => { dialogSeen = d.message(); await d.dismiss(); });
  await page.getByRole('button', { name: /Finish session/ }).first().click();
  await page.waitForTimeout(600);
  check('finish under 1min 0q asks confirm and stays', dialogSeen.includes('under 1 minute') && page.url().includes('session.html'));

  // Diagnostic desktop: step 3 full width, no blank void beside step 4.
  const desk = await context.newPage();
  await desk.setViewportSize({ width: 1440, height: 1000 });
  await desk.goto('http://localhost:3251/diagnostic.html');
  await desk.waitForTimeout(1200);
  const widths = await desk.evaluate(() => {
    const grid = document.querySelector('.diagnostic-grid');
    const three = document.querySelector('.diagnostic-step-three');
    const four = document.querySelector('.diagnostic-step-four');
    return { grid: grid?.getBoundingClientRect().width, three: three?.getBoundingClientRect().width, fourTop: four?.getBoundingClientRect().top, threeBottom: three?.getBoundingClientRect().bottom };
  });
  check('diagnostic step3 full width desktop', widths.three > widths.grid * 0.95 && widths.fourTop >= widths.threeBottom - 2);
  await desk.screenshot({ path: `${out}/diagnostic-desktop.png` });

  // Board optimistic mark: local resource, mark helpful, content-key mark saved.
  await page.evaluate(({ state }) => {
    localStorage.setItem('studypulse-v2', JSON.stringify({ ...state, joined: false, resources: [{ id: 'r-123', kind: 'note', title: 'Isotope note', topic: 'Atomic Theory', by: 'Guest student' }] }));
    localStorage.removeItem('studypulse-session-runtime');
  }, { state: STATE });
  await page.goto('http://localhost:3251/board.html');
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Helpful', exact: true }).first().click();
  await page.waitForTimeout(400);
  const marks = await page.evaluate(() => JSON.parse(localStorage.getItem('studypulse-v2')).boardMarks);
  check('board optimistic mark saved by id and content key', Boolean(marks['r-123']?.helpful && marks['note|isotope note|Guest student']?.helpful));
  check('no page errors', errors.length === 0);
  console.log(`PASS ${checks.length}/${checks.length}`);
} finally {
  await browser.close();
  srv.kill();
}
