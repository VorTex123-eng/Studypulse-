import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

const out = '/home/hatch/workspace/your_files/studypulse-weak-focus-today';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], { env: { ...process.env, PORT: '3253' }, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch({ executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome', args: ['--no-sandbox'] });
const checks = [];
const check = (name, ok) => { checks.push(name); if (!ok) throw new Error(`FAIL: ${name}`); console.log('ok', name); };
const MATERIAL = 'CHM101 Atomic Theory. Isotopes have the same atomic number and different mass numbers. Isobars have the same mass number and different atomic numbers. Atomic radius decreases across a period because nuclear charge increases and pulls electrons closer. Ionisation energy increases across a period and decreases down a group. Electron affinity is energy released when a gaseous atom gains an electron.';
const FOCUS = ['Isotopes', 'Isobars', 'Atomic radius', 'Ionisation energy', 'Electron affinity'];
const QUESTIONS = Array.from({ length: 10 }, (_, i) => ({
  q: `Question ${i + 1} from your CHM101 material?`,
  options: [`Correct ${i + 1}`, `Wrong A ${i + 1}`, `Wrong B ${i + 1}`, `Wrong C ${i + 1}`],
  answer: 0, why: `Your material supports correct ${i + 1}.`, focus: FOCUS[i % FOCUS.length],
}));
const payloads = [];
try {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/ai', async route => {
    const body = JSON.parse(route.request().postData() || '{}');
    payloads.push(body);
    const replies = {
      diagnostic: { mode: 'gemini', questions: QUESTIONS },
      explain: { mode: 'gemini', text: 'Atomic radius falls across a period because nuclear charge rises and pulls electrons closer. Ionisation energy rises across a period for the same reason.', trap: 'Saying radius grows across a period.' },
      practice: { mode: 'gemini', question: { q: 'Why does atomic radius fall across a period?', options: ['Nuclear charge rises', 'Electrons leave', 'Mass falls', 'Shells disappear'], answer: 0, why: 'Stronger nuclear pull draws electrons closer.' } },
    };
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(replies[body.task] || { mode: 'local-fallback' }) });
  });
  await page.goto('http://localhost:3253/index.html');
  await page.evaluate((material) => {
    localStorage.clear();
    localStorage.setItem('studypulse-v2', JSON.stringify({
      profile: { name: 'Guest student', email: '', guest: true }, lastProfileName: 'Guest student', onboarded: false,
      course: 'CHM101', topic: 'Atomic Theory', customTopic: '', style: 'step-by-step',
      confidence: 3, energy: 3, sleep: 7, stress: 2, timeAvailable: 30, calendar: '',
      materialText: material, materialName: 'chm101.pdf', materialSource: 'upload', aiConsent: true,
      diagAnswers: {}, sessionsList: [{
        id: 'sess-old', at: Date.now() - 86400000, topic: 'Atomic Theory', course: 'CHM101',
        minutes: 10, correct: 2, answered: 3, score: 67, fuzzy: 'why radius falls across a period', reflection: 'Nuclear charge matters.',
      }], resources: [], boardMarks: {}, pendingBoardMarks: [],
    }));
  }, MATERIAL);

  await page.goto('http://localhost:3253/diagnostic.html');
  await page.waitForTimeout(1100);
  await page.getByRole('button', { name: 'Make 10 questions from my material' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.diag-question').length === 10);
  for (let i = 0; i < 10; i++) {
    await page.locator('.diag-question').nth(i).locator('.diag-option').nth(i < 7 ? 0 : 1).click();
  }
  await page.getByRole('button', { name: 'Submit answers' }).click();
  await page.waitForFunction(() => document.body.textContent.includes('Weak parts:'));
  const report = await page.locator('.diag-report').innerText();
  check('diagnostic report names weak parts', report.includes('Atomic radius') && report.includes('Ionisation energy') && report.includes('Electron affinity'));
  await page.getByRole('button', { name: 'Save diagnostic' }).click();
  await page.waitForFunction(() => document.querySelector('.floating-cta')?.textContent.includes('Start'));
  check('guest diagnostic saved', await page.evaluate(() => JSON.parse(localStorage.getItem('studypulse-v2')).onboarded === true));

  await page.goto('http://localhost:3253/today.html');
  await page.waitForTimeout(1200);
  const order = await page.evaluate(() => {
    const plan = document.querySelector('.today-plan-lead').getBoundingClientRect();
    const circle = document.querySelector('.today-circle-secondary').getBoundingClientRect();
    return { planTop: plan.top + window.scrollY, circleTop: circle.top + window.scrollY, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  const today = await page.locator('body').innerText();
  check('Today leads with Start reading', today.includes('Start reading') && await page.getByRole('button', { name: /Start reading/ }).first().isVisible());
  check('Today plan above empty circle', order.planTop < order.circleTop);
  check('Today shows weak parts and fuzzy point', today.includes('Weak parts first:') && today.includes('why radius falls across a period'));
  check('empty circle is secondary and optional', today.toLowerCase().includes('circle pulse · optional') && today.includes('Solo works.'));
  check('floating CTA starts reading', (await page.locator('.floating-cta').innerText()).includes('Start reading'));
  check('no horizontal overflow Today', order.overflow <= 0);
  await page.screenshot({ path: `${out}/today-start-mobile.png` });

  await page.locator('.today-start-button').click();
  await page.waitForURL('**/session.html');
  await page.waitForFunction(() => document.body.textContent.includes('Focusing on your weak parts:'), null, { timeout: 10000 });
  await page.waitForFunction(() => document.body.textContent.includes('Why does atomic radius fall'), null, { timeout: 10000 });
  const session = await page.locator('body').innerText();
  check('Session banner names weak parts', session.includes('Focusing on your weak parts: Atomic radius, Ionisation energy, Electron affinity'));
  check('Session banner names last fuzzy point', session.includes('Last fuzzy point: why radius falls across a period'));
  const explainPayload = payloads.find(p => p.task === 'explain');
  const practicePayload = payloads.find(p => p.task === 'practice');
  check('explain payload carries focus', explainPayload?.weakTopics?.includes('Atomic radius') && explainPayload?.fuzzyPoint === 'why radius falls across a period');
  check('practice payload carries focus', practicePayload?.weakTopics?.includes('Ionisation energy') && practicePayload?.fuzzyPoint === 'why radius falls across a period');
  await page.locator('.focus-banner').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/session-focus-mobile.png` });
  check('no page errors', errors.length === 0);
  console.log(`Weak focus Today drive ${checks.length}/${checks.length} pass`);
} finally {
  await browser.close();
  srv.kill();
}
