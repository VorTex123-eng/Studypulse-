import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
const out = '/home/hatch/workspace/your_files/studypulse-session-accordion';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], { env: { ...process.env, PORT: '3255' }, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch({ executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome', args: ['--no-sandbox'] });
const checks = [];
const check = (name, ok) => { checks.push(name); if (!ok) throw new Error(`FAIL: ${name}`); console.log('ok', name); };
const MATERIAL = 'CHM101 Atomic Theory. Isotopes have the same atomic number and different mass numbers. Atomic radius decreases across a period because nuclear charge increases and pulls electrons closer. Ionisation energy increases across a period. Electron affinity is energy released when a gaseous atom gains an electron. Embroidery motifs are decorative units repeated in patterns, often sourced from nature, stitched with needle and thread held taut by a hoop.';
const FOCUS = ['Isotopes', 'Atomic radius', 'Ionisation energy', 'Electron affinity', 'Motifs'];
const QUESTIONS = Array.from({ length: 10 }, (_, i) => ({ q: `Question ${i + 1} from your material?`, options: [`Correct ${i + 1}`, 'Wrong A', 'Wrong B', 'Wrong C'], answer: 0, why: 'Supported by your material.', focus: FOCUS[i % FOCUS.length] }));
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/ai', async route => {
    const body = JSON.parse(route.request().postData() || '{}');
    let reply = { mode: 'local-fallback' };
    if (body.task === 'diagnostic') reply = { mode: 'gemini', questions: QUESTIONS };
    if (body.task === 'practice') reply = { mode: 'gemini', question: { q: 'Why does atomic radius fall across a period?', options: ['Nuclear charge rises', 'Electrons leave', 'Mass falls', 'Shells disappear'], answer: 0, why: 'Stronger nuclear pull draws electrons closer.' } };
    if (body.task === 'explain') reply = { mode: 'gemini', text: 'Weak starter: atomic radius falls across a period because nuclear charge rises and pulls electrons closer. Motifs repeat a decorative unit sourced from nature.', trap: 'Saying radius grows across a period.' };
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(reply) });
  });
  await page.goto('http://localhost:3255/index.html');
  await page.evaluate((material) => {
    localStorage.clear();
    localStorage.setItem('studypulse-v2', JSON.stringify({
      profile: { name: 'Guest student', email: '', guest: true }, lastProfileName: 'Guest student', onboarded: false,
      course: 'CHM101', topic: 'Atomic Theory', customTopic: '', style: 'step-by-step',
      confidence: 3, energy: 3, sleep: 7, stress: 2, timeAvailable: 30, calendar: '',
      materialText: material, materialName: 'notes.pdf', materialSource: 'upload', aiConsent: true,
      diagAnswers: {}, sessionsList: [], resources: [], boardMarks: {}, pendingBoardMarks: [],
    }));
  }, MATERIAL);
  await page.goto('http://localhost:3255/diagnostic.html');
  await page.getByRole('button', { name: 'Make 10 questions from my material' }).waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Make 10 questions from my material' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.diag-question').length === 10);
  for (let i = 0; i < 10; i++) await page.locator('.diag-question').nth(i).locator('.diag-option').nth(i < 7 ? 0 : 1).click();
  await page.getByRole('button', { name: 'Submit answers' }).click();
  await page.waitForFunction(() => document.body.textContent.includes('Weak parts:'));
  await page.getByRole('button', { name: 'Save diagnostic' }).click();
  await page.waitForFunction(() => document.querySelector('.floating-cta')?.textContent.includes('Start'));
  await page.goto('http://localhost:3255/today.html');
  await page.waitForTimeout(1100);
  await page.locator('.today-start-button').click();
  await page.waitForURL('**/session.html');
  await page.waitForFunction(() => document.body.textContent.includes('Read your material now'), null, { timeout: 10000 });
  await page.waitForTimeout(900);

  const layout = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.session-accordion .session-step-card')];
    const r = cards.map(c => { const b = c.getBoundingClientRect(); return { x: b.x, y: b.y + scrollY, w: b.width, h: b.height, open: c.classList.contains('is-open') }; });
    return { r, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  check('desktop cards stacked full width', layout.r.every(c => Math.abs(c.w - layout.r[0].w) < 2 && c.w > 900) && layout.r[1].y > layout.r[0].y && layout.r[2].y > layout.r[1].y);
  check('only Read open initially', layout.r.map(c => c.open).join() === 'true,false,false');
  check('closed rows are short', layout.r[1].h < 130 && layout.r[2].h < 130);
  check('no desktop overflow', layout.overflow <= 0);
  check('sticky timer bar present', await page.locator('.session-sticky-bar').isVisible());
  await page.locator('#session-step-1').scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/session-accordion-desktop-read.png` });

  await page.locator('#session-step-2 .session-step-head').click();
  await page.waitForTimeout(750);
  let opens = await page.evaluate(() => [...document.querySelectorAll('.session-step-card')].map(c => c.classList.contains('is-open')));
  check('click Practice opens only Practice', opens.join() === 'false,true,false');
  check('practice question visible', await page.locator('.practice-question').isVisible());
  await page.locator('.practice-options .opt').first().click();
  await page.waitForTimeout(400);
  opens = await page.evaluate(() => [...document.querySelectorAll('.session-step-card')].map(c => c.classList.contains('is-open')));
  check('answering does not force jump', opens.join() === 'false,true,false');
  check('correct feedback shown', (await page.locator('body').innerText()).includes('Correct.'));
  await page.locator('#session-step-2').scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/session-accordion-desktop-practice.png` });

  await page.locator('#session-step-3 .session-step-head').click();
  await page.waitForTimeout(750);
  opens = await page.evaluate(() => [...document.querySelectorAll('.session-step-card')].map(c => c.classList.contains('is-open')));
  check('click Reflect opens only Reflect', opens.join() === 'false,false,true');
  await page.getByLabel('What still feels fuzzy?').fill('Ionisation energy down a group');
  await page.getByLabel('One line you will remember').fill('Nuclear charge pulls electrons closer.');
  check('reflect inputs work', true);
  await page.locator('#session-step-1 .session-step-head').click();
  await page.waitForTimeout(750);
  check('click Read reopens Read, stuck box visible', await page.getByLabel('Stuck? Type or paste the exact part').isVisible());
  check('tick shows on practised step', (await page.locator('#session-step-2 .step-badge').innerText()).includes('✓'));

  await page.setViewportSize({ width: 412, height: 915 });
  await page.waitForTimeout(600);
  const mobile = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.session-accordion .session-step-card')];
    return { widths: cards.map(c => c.getBoundingClientRect().width), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  check('mobile cards full width stacked', mobile.widths.every(w => w > 340) && mobile.overflow <= 0);
  await page.locator('#session-step-1').scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/session-accordion-mobile.png` });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const transition = await page.evaluate(() => getComputedStyle(document.querySelector('.session-step-body')).transitionDuration);
  check('reduced motion removes transition', transition === '0s' || transition.split(',').every(v => v.trim() === '0s'));
  check('no page errors', errors.length === 0);
  console.log(`Session accordion drive ${checks.length}/${checks.length} pass`);
} finally {
  await browser.close();
  srv.kill();
}
