// Visible-control + narrow audit against the current account page.
// Seeds a signed-in-looking local state with long words, then walks every
// page at 320px checking overflow, dead controls and empty states.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';

const srv = spawn('node', ['scripts/serve-static.mjs'], {
  env: { ...process.env, PORT: '3242' }, stdio: 'ignore',
});
await new Promise(resolve => setTimeout(resolve, 1200));
const browser = await chromium.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',
  args: ['--no-sandbox'],
});
const checks = [];
const check = (name, ok) => { checks.push([name, Boolean(ok)]); if (!ok) throw new Error(name); };
const base = 'http://localhost:3242';
const LONG = 'Supercalifragilisticexpialidocious'.repeat(3);

try {
  const context = await browser.newContext({ viewport: { width: 320, height: 700 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', dialog => dialog.dismiss());
  await page.route('**/api/ai', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ mode: 'local', text: '', question: null }),
  }));
  await page.goto(`${base}/index.html`);
  await page.evaluate((long) => {
    localStorage.setItem('studypulse-v2', JSON.stringify({
      profile: { name: `Guest AB12`, email: '', guest: true },
      lastProfileName: 'Guest AB12', onboarded: true,
      course: long, topic: long, calendar: long, checkin: long,
      plan: { minutes: 25, intensity: 'standard', difficultyStart: 2, topic: long, why: [long] },
      materialText: 'Atomic radius decreases across a period because effective nuclear charge rises. '.repeat(4),
      materialName: long, aiConsent: true,
      sessionsList: [{ id: 's1', at: Date.now(), minutes: 25, topic: long, reflection: long, fuzzy: long, correct: 3, answered: 4, gapBefore: 0, gapAfter: 100 }],
      resources: [{ id: 'r1', kind: 'note', title: long, topic: long, by: long }],
      circles: [
        { code: 'AAAA11', name: long, course: 'CHM101', topic: 'A', capacity: 12, isAdmin: true },
        { code: 'BBBB22', name: 'Second circle', course: 'MTH101', topic: 'B', capacity: 8 },
      ],
      joined: true, circleCode: 'AAAA11', circleName: long,
    }));
  }, LONG);

  for (const path of ['index.html', 'account.html', 'diagnostic.html', 'today.html',
    'session.html', 'circle.html', 'board.html', 'progress.html']) {
    await page.goto(`${base}/${path}`);
    await page.waitForTimeout(1100);
    check(`${path} no horizontal overflow at 320px`, await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    ));
    const unnamed = await page.evaluate(() => [...document.querySelectorAll('button')]
      .filter(b => b.offsetParent !== null)
      .filter(b => !(b.textContent || '').trim() && !b.getAttribute('aria-label') && !b.title)
      .length);
    check(`${path} every visible button has a name`, unnamed === 0);
  }

  await page.goto(`${base}/circle.html`);
  await page.waitForTimeout(1100);
  check('circles switcher lists both circles',
    (await page.textContent('body')).includes('Your circles')
    && (await page.textContent('body')).includes('BBBB22'));

  await page.goto(`${base}/progress.html`);
  await page.waitForTimeout(1100);
  const progress = await page.textContent('body');
  check('progress forgiving streak label', /forgiving streak/i.test(progress));

  await page.goto(`${base}/board.html`);
  await page.waitForTimeout(1100);
  const searchMax = await page.locator('#board-search').getAttribute('maxlength');
  const stuckMax = await page.locator('#board-stuck').getAttribute('maxlength');
  check('board input limits', searchMax === '100' && stuckMax === '200');

  check('no page errors', errors.length === 0);
  if (errors.length) console.log(errors.join('\n'));
  console.log(checks.map(([n, ok]) => `${ok ? 'PASS' : 'FAIL'} ${n}`).join('\n'));
  console.log(`Frontend audit drive: ${checks.filter(([, ok]) => ok).length}/${checks.length} pass`);
  await context.close();
} finally {
  await browser.close();
  srv.kill();
}
