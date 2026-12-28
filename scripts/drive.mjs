// Current-app smoke drive: landing -> dedicated account page -> guest ->
// today/diagnostic/session/board/progress/circle, drawer and bottom nav.
// No demo mode, no landing sign-in form, no local-profile picker.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';

const srv = spawn('node', ['scripts/serve-static.mjs'], {
  env: { ...process.env, PORT: '3241' }, stdio: 'ignore',
});
await new Promise(resolve => setTimeout(resolve, 1200));
const browser = await chromium.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',
  args: ['--no-sandbox'],
});
const checks = [];
const check = (name, ok) => { checks.push([name, Boolean(ok)]); if (!ok) throw new Error(name); };
const base = 'http://localhost:3241';

try {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', dialog => dialog.accept());
  await page.route('**/api/ai', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ mode: 'local', text: 'Local explanation.', question: null }),
  }));

  await page.goto(`${base}/index.html`);
  await page.waitForTimeout(1200);
  check('landing has no sign-in form', await page.locator('input[type="password"]').count() === 0);

  await page.goto(`${base}/account.html`);
  await page.getByRole('button', { name: /Continue as guest/i }).waitFor({ timeout: 10000 });
  const formBox = await page.locator('.account-page-card').boundingBox();
  const introBox = await page.locator('.account-intro').boundingBox();
  check('mobile account form comes before intro', formBox && introBox && formBox.y < introBox.y);

  await page.getByRole('button', { name: /Continue as guest/i }).click();
  await page.waitForURL(/diagnostic\.html|today\.html/, { timeout: 10000 });
  const guest = await page.evaluate(() => JSON.parse(localStorage.getItem('studypulse-v2') || '{}').profile);
  check('guest name is unique and clear', /^Guest [A-Z0-9]{4}$/.test(guest?.name || ''));

  for (const [path, label] of [
    ['today.html', 'Today'], ['diagnostic.html', 'Diagnostic'],
    ['session.html', 'Session'], ['board.html', 'Board'],
    ['progress.html', 'Progress'], ['circle.html', 'Circle'],
  ]) {
    await page.goto(`${base}/${path}`);
    await page.waitForTimeout(1100);
    const body = await page.textContent('body');
    check(`${label} page renders`, body.length > 100);
    check(`${label} no horizontal overflow`, await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    ));
  }

  await page.goto(`${base}/today.html`);
  await page.waitForTimeout(1100);
  await page.getByRole('button', { name: /Open menu|Menu/i }).first().click();
  await page.waitForTimeout(500);
  check('drawer opens', await page.evaluate(() => document.body.className.includes('drawer-open')
    || Boolean(document.querySelector('.drawer.open'))));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  await page.reload();
  await page.waitForTimeout(1100);
  check('reload keeps guest session', await page.evaluate(
    () => Boolean(JSON.parse(localStorage.getItem('studypulse-v2') || '{}').profile),
  ));
  check('no page errors', errors.length === 0);
  if (errors.length) console.log(errors.join('\n'));
  console.log(checks.map(([n, ok]) => `${ok ? 'PASS' : 'FAIL'} ${n}`).join('\n'));
  console.log(`Drive: ${checks.filter(([, ok]) => ok).length}/${checks.length} pass`);
  await context.close();
} finally {
  await browser.close();
  srv.kill();
}
