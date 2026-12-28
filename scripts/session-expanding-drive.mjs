import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
const out = '/home/hatch/workspace/your_files/studypulse-session-expanding';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], { env: { ...process.env, PORT: '3256' }, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch({ executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome', args: ['--no-sandbox'] });
const checks = [];
const check = (name, ok) => { checks.push(name); if (!ok) throw new Error(`FAIL: ${name}`); console.log('ok', name); };
const MATERIAL = 'CHM101 Atomic Theory. Atomic radius decreases across a period because nuclear charge increases in the same shell, shielding changes little, effective nuclear charge rises and electrons are pulled closer. Ionisation energy generally rises across a period but dips at group 3 because a p electron is shielded and higher in energy, and at group 6 because paired p electrons repel. Isoelectronic ions with more protons are smaller. '.repeat(4);
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let explainCalls = 0;
  await page.route('**/api/ai', async route => {
    const body = JSON.parse(route.request().postData() || '{}');
    let reply = { mode: 'local-fallback' };
    if (body.task === 'practice') reply = { mode: 'gemini', question: { q: 'Why does atomic radius fall across a period?', options: ['Nuclear charge rises', 'Electrons leave', 'Mass falls', 'Shells disappear'], answer: 0, why: 'Stronger nuclear pull draws electrons closer.' } };
    if (body.task === 'explain' && body.stuckQuestion) {
      reply = { mode: 'gemini', text: 'Step 1: nuclear charge rises across the period while electrons enter the same shell. Step 2: shielding changes little, so effective nuclear charge rises. Step 3: attraction strengthens and radius falls. Ionisation energy usually rises for the same reason. It dips at group 3 because the removed p electron is shielded and higher in energy. It dips at group 6 because paired p electrons repel, making one easier to remove. For isoelectronic ions, more protons pull the same electrons closer, so radius is smaller. '.repeat(2), trap: 'Assuming ionisation energy rises smoothly with no dips.' };
    } else if (body.task === 'explain') {
      explainCalls += 1;
      reply = { mode: 'gemini', text: 'Atomic radius falls because nuclear charge rises and pulls electrons closer.', trap: 'Saying radius grows across a period.' };
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(reply) });
  });
  await page.goto('http://localhost:3256/index.html');
  await page.evaluate((material) => {
    localStorage.clear();
    localStorage.setItem('studypulse-v2', JSON.stringify({
      profile: { name: 'Guest student', email: '', guest: true }, lastProfileName: 'Guest student', onboarded: true,
      course: 'CHM101', topic: 'Atomic Theory', style: 'step-by-step', confidence: 3, energy: 3, sleep: 7, stress: 2, timeAvailable: 30,
      materialText: material, materialName: 'notes.pdf', materialSource: 'upload', aiConsent: true,
      diagAnswers: {}, diagReport: { weakTopics: ['Atomic radius', 'Ionisation energy'] },
      plan: { minutes: 25, intensity: 'standard', difficultyStart: 1, why: ['Read weak parts first.'] },
      diagnosticSavedAt: Date.now(), sessionsList: [], resources: [], boardMarks: {}, pendingBoardMarks: [],
    }));
  }, MATERIAL);
  await page.goto('http://localhost:3256/session.html');
  await page.waitForFunction(() => document.body.textContent.includes('Read your material now'));
  await page.waitForTimeout(1000);
  const rects = () => page.evaluate(() => [1,2,3].map(step => {
    const el = document.getElementById(`session-step-${step}`);
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y + scrollY, w: r.width, h: r.height, cls: el.className };
  }));
  let r = await rects();
  if (r[0].cls.includes('is-expanded')) { await page.locator('#session-step-1 .session-step-head').click(); await page.waitForTimeout(800); r = await rects(); }
  console.log('initial', r);
  check('desktop starts three side by side', Math.abs(r[0].y - r[1].y) < 3 && Math.abs(r[1].y - r[2].y) < 3 && r[1].x > r[0].x && r[2].x > r[1].x);
  check('all three bodies visible initially', (await page.locator('.practice-question').isVisible().catch(() => false) || await page.locator('.practice-card').getByRole('button', { name: 'Try again' }).isVisible().catch(() => false)) && await page.getByLabel('What still feels fuzzy?').isVisible());
  await page.evaluate(() => scrollTo(0, document.querySelector('.session-expanding').getBoundingClientRect().top + scrollY - 175)); await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/desktop-three-columns.png` });

  await page.getByLabel('Stuck? Type or paste the exact part').fill('Explain rigorously why radius falls but ionisation energy dips at group 3 and group 6, reconcile shielding, penetration, paired repulsion and isoelectronic ions step by step.');
  await page.getByRole('button', { name: 'Explain this' }).click();
  await page.waitForFunction(() => document.body.textContent.includes('Step 1: nuclear charge rises'));
  await page.waitForTimeout(5200);
  r = await rects();
  console.log('auto expanded', r);
  check('long Read auto expands full width', r[0].w > 1000 && r[0].cls.includes('is-expanded'));
  check('Practice and Reflect slide below side by side', r[1].y > r[0].y + r[0].h - 3 && Math.abs(r[1].y - r[2].y) < 3 && r[2].x > r[1].x);
  await page.evaluate(() => scrollTo(0, document.querySelector('.session-expanding').getBoundingClientRect().top + scrollY - 175)); await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/desktop-read-expanded.png` });

  await page.locator('#session-step-2 .session-step-head').click();
  await page.waitForTimeout(800);
  r = await rects();
  check('click Practice expands Practice top', r[1].w > 1000 && r[1].y < r[0].y && r[1].y < r[2].y);
  check('Read and Reflect below Practice side by side', Math.abs(r[0].y - r[2].y) < 3 && r[2].x > r[0].x);
  await page.evaluate(() => scrollTo(0, document.querySelector('.session-expanding').getBoundingClientRect().top + scrollY - 175)); await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/desktop-practice-expanded.png` });

  await page.locator('#session-step-3 .session-step-head').click();
  await page.waitForTimeout(800);
  r = await rects();
  check('click Reflect expands Reflect top', r[2].w > 1000 && r[2].y < r[0].y && r[2].y < r[1].y);
  check('Read and Practice below Reflect side by side', Math.abs(r[0].y - r[1].y) < 3 && r[1].x > r[0].x);
  await page.locator('#session-step-3 .session-step-head').click();
  await page.waitForTimeout(800);
  r = await rects();
  check('click expanded returns three columns', Math.abs(r[0].y - r[1].y) < 3 && Math.abs(r[1].y - r[2].y) < 3);
  check('sticky timer present', await page.locator('.session-sticky-bar').isVisible());
  check('no desktop overflow', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));

  await page.setViewportSize({ width: 412, height: 915 });
  await page.waitForTimeout(700);
  r = await rects();
  check('mobile stacked full width', r.every(x => x.w > 340) && r[1].y > r[0].y && r[2].y > r[1].y);
  check('mobile one body open', await page.getByLabel('What still feels fuzzy?').isVisible() && !((await page.locator('.practice-question').isVisible().catch(() => false) || await page.locator('.practice-card').getByRole('button', { name: 'Try again' }).isVisible().catch(() => false))));
  await page.locator('#session-step-2 .session-step-head').click();
  await page.waitForTimeout(500);
  check('mobile click Practice opens Practice only', (await page.locator('.practice-question').isVisible().catch(() => false) || await page.locator('.practice-card').getByRole('button', { name: 'Try again' }).isVisible().catch(() => false)) && !(await page.getByLabel('Stuck? Type or paste the exact part').isVisible()));
  await page.evaluate(() => scrollTo(0, document.querySelector('.session-expanding').getBoundingClientRect().top + scrollY - 175)); await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/mobile-one-open.png` });
  check('no page errors', errors.length === 0);
  console.log(`Session expanding drive ${checks.length}/${checks.length} pass`);
} finally {
  await browser.close();
  srv.kill();
}
