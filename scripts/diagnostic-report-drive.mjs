import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

const out = '/home/hatch/workspace/your_files/studypulse-diagnostic-report';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], {
  env: { ...process.env, PORT: '3247' }, stdio: 'ignore',
});
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',
  args: ['--no-sandbox'],
});
const checks = [];
const check = (name, ok) => { checks.push(name); if (!ok) throw new Error(`FAIL: ${name}`); console.log('ok', name); };

const MATERIAL = 'CHM101 Atomic Theory and Periodic Table. Isotopes have the same atomic number and different mass numbers. '
  + 'Isobars have the same mass number and different atomic numbers. Atomic radius decreases across a period because nuclear charge increases. '
  + 'Ionisation energy increases across a period and decreases down a group. Electron affinity is energy released when a gaseous atom gains an electron. '
  + 'Dalton said atoms are indivisible, later work found electrons, protons and neutrons inside the atom.';
const FOCUS = ['Isotopes', 'Isobars', 'Atomic radius', 'Ionisation energy', 'Electron affinity'];
const QUESTIONS = Array.from({ length: 10 }, (_, i) => ({
  q: `Question ${i + 1} from your CHM101 material?`,
  options: [`Correct ${i + 1}`, `Wrong A ${i + 1}`, `Wrong B ${i + 1}`, `Wrong C ${i + 1}`],
  answer: 0, why: `Your material supports correct ${i + 1}.`, focus: FOCUS[i % FOCUS.length],
}));
const REPLIES = {
  diagnostic: { mode: 'gemini', model: 'mock', questions: QUESTIONS },
  explain: { mode: 'gemini', model: 'mock', text: 'From your saved material: isotopes share atomic number, isobars share mass number, and radius falls across a period as nuclear charge rises.', trap: 'Mixing isotopes with isobars.' },
  practice: { mode: 'gemini', model: 'mock', question: { q: 'Which pair are isotopes?', options: ['Same atomic number', 'Same mass number', 'Same neutrons', 'Same protons and neutrons'], answer: 0, why: 'Isotopes share atomic number.' } },
};

try {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/ai', async route => {
    const body = JSON.parse(route.request().postData() || '{}');
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(REPLIES[body.task] || { mode: 'local-fallback' }) });
  });
  await page.goto('http://localhost:3247/index.html');
  await page.evaluate((material) => {
    localStorage.clear();
    localStorage.setItem('studypulse-v2', JSON.stringify({
      profile: { name: 'Guest student', email: '', guest: true }, onboarded: false,
      course: 'CHM101', topic: 'Atomic Theory', customTopic: '', style: 'step-by-step',
      confidence: 3, energy: 3, sleep: 7, stress: 5, timeAvailable: 10, calendar: '',
      materialText: material, materialName: 'chm101-telepresence-note-short.pdf', materialSource: 'upload',
      aiConsent: true, diagAnswers: {}, sessionsList: [], resources: [],
    }));
  }, MATERIAL);

  await page.goto('http://localhost:3247/diagnostic.html', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForURL('**/diagnostic.html', { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(1100);
  const body1 = await page.locator('body').innerText();
  if (!body1.includes('words ready')) console.log('DEBUG BODY', body1.slice(0, 2000));
  check('uploaded material compact summary only', body1.includes('chm101-telepresence-note-short.pdf')
    && body1.includes('words ready') && !body1.includes('characters')
    && await page.locator('.material-preview').count() === 0
    && await page.locator('#material-text').count() === 0);
  await page.locator('.material-card').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/material-compact-mobile.png` });

  await page.getByRole('button', { name: 'Make 10 questions from my material' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.diag-question').length === 10);
  check('10 questions rendered', true);
  check('submit disabled before all answered', await page.getByRole('button', { name: 'Submit answers' }).isDisabled());

  // Answer 7 correct, 3 wrong. No marking before submit.
  for (let i = 0; i < 10; i++) {
    const q = page.locator('.diag-question').nth(i);
    await q.locator('.diag-option').nth(i < 7 ? 0 : 1).click();
  }
  const beforeSubmit = await page.locator('body').innerText();
  check('no score or marking before submit', !beforeSubmit.includes('Your report')
    && !beforeSubmit.includes('70%') && await page.locator('.diag-option.right').count() === 0
    && beforeSubmit.includes('10 of 10 answered'));
  await page.locator('.diag-question').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/knowledge-check-mobile.png` });

  await page.getByRole('button', { name: 'Submit answers' }).click();
  await page.waitForFunction(() => document.body.textContent.includes('Your report'));
  const report = await page.locator('.diag-report').innerText();
  check('report score weak topics recommendation', report.includes('70%')
    && report.includes('7 of 10 correct') && report.includes('Weak parts:')
    && report.includes('Recommended intensity:'));
  check('options marked after submit', await page.locator('.diag-option.right').count() === 10
    && await page.locator('.diag-option.wrong').count() === 3);
  await page.locator('.diag-report').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/diagnostic-report-mobile.png` });

  // Student override: choose deep despite recommendation.
  await page.locator('.diag-intensity').getByRole('button', { name: 'Deep' }).click();
  await page.getByRole('button', { name: 'Save diagnostic' }).click();
  await page.waitForFunction(() => document.querySelector('.floating-cta')?.textContent.includes('Start'));
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('studypulse-v2')));
  check('save sets onboarded plan override signature', stored.onboarded === true
    && stored.plan.intensity === 'standard' && stored.plan.why.some(x => x.includes('Deep is not safe')) && Boolean(stored.diagnosticSavedSignature)
    && stored.diagReport.score === 70);
  check('floating CTA becomes Start session', (await page.locator('.floating-cta').innerText()).includes('Start'));
  await page.locator('#diagnostic-save').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/saved-start-mobile.png` });

  // Session page before starting: no upload card, explanation + practice ready.
  await page.goto('http://localhost:3247/session.html');
  await page.waitForFunction(() => document.body.textContent.includes('AI explanation from your material'), null, { timeout: 10000 });
  await page.waitForFunction(() => document.body.textContent.includes('Which pair are isotopes?'), null, { timeout: 10000 });
  const sessionBody = await page.locator('body').innerText();
  check('session recognises saved diagnostic', !sessionBody.includes('Add your materials.')
    && sessionBody.includes('AI explanation from your material')
    && sessionBody.includes('Question ready'));
  await page.locator('.explain-card').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/session-ready-mobile.png` });

  // Start from floating CTA, practice becomes answerable.
  await page.locator('.floating-cta').click();
  await page.waitForTimeout(1400);
  await page.locator('.practice-card .session-step-head').click();
  await page.waitForTimeout(500);
  check('start keeps practice question', (await page.locator('body').innerText()).includes('Which pair are isotopes?'));
  await page.locator('.practice-card .opt').first().click();
  await page.waitForFunction(() => document.body.textContent.includes('Correct.'));
  check('practice answerable after start', true);

  // Today also has no Add materials card.
  await page.goto('http://localhost:3247/today.html');
  await page.waitForTimeout(1100);
  check('today has no upload card after save', !(await page.locator('body').innerText()).includes('Add your materials.'));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('no horizontal overflow', overflow <= 0);
  check('no page errors', errors.length === 0);
  console.log(`Diagnostic report drive ${checks.length}/${checks.length} pass`);
} finally {
  await browser.close();
  srv.kill();
}
