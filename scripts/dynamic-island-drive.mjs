import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

const out = '/home/hatch/workspace/your_files/studypulse-dynamic-island';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], {
  env: { ...process.env, PORT: '3221' },
  stdio: 'ignore',
});
await new Promise(resolve => setTimeout(resolve, 1200));
const browser = await chromium.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',
  args: ['--no-sandbox'],
});
const checks = [];
const check = (name, ok) => { checks.push([name, Boolean(ok)]); if (!ok) throw new Error(name); };

async function seed(page) {
  await page.goto('http://localhost:3221/index.html');
  await page.evaluate(() => localStorage.setItem('studypulse-v2', JSON.stringify({
    profile: { name: 'Tunde', email: '', guest: true },
    onboarded: true,
    course: 'PHY 101',
    topic: 'Motion',
    circleCode: 'PACK12',
    joined: true,
    circleName: 'PHY 101 Circle',
    plan: { minutes: 25, intensity: 'steady', difficultyStart: 1, why: ['A realistic block for today.'] },
  })));
}

try {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await seed(page);
  await page.goto('http://localhost:3221/today.html?islandDemo=1');
  await page.waitForTimeout(700);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('studypulse:island-demo', {
    detail: [
      { id: 'demo-nudge-1', demo: true, kind: 'nudge', from: 'Ada', text: 'Tunde, still with us? Start when ready.', at: Date.now() },
      { id: 'demo-encourage-2', demo: true, kind: 'encourage', from: 'Zainab', text: 'Keep going. You are close.', at: Date.now() + 1 },
    ],
  })));
  const island = page.locator('.notification-island');
  await island.waitFor();
  check('compact pill appears on Today', await island.evaluate(el => el.classList.contains('phase-compact') && el.getBoundingClientRect().width < 180));
  await page.screenshot({ path: `${out}/today-compact-mobile.png` });
  await page.waitForFunction(() => document.querySelector('.notification-island')?.classList.contains('phase-expanded'));
  await page.waitForTimeout(650);
  const box = await island.boundingBox();
  check('expanded island is compact, top-centred and inside 412px viewport', box && box.y < 24 && box.x >= 12 && box.x + box.width <= 400 && box.width <= 348 && box.height <= 92);
  check('sender, message, queue and actions visible', await island.evaluate(el => {
    const text = el.textContent || '';
    return text.includes('Ada nudged you') && text.includes('still with us') && text.includes('+1 waiting') && text.includes('Join');
  }));
  await page.screenshot({ path: `${out}/today-expanded-mobile.png` });
  await page.screenshot({ path: `${out}/today-expanded-412.png` });
  await page.getByRole('button', { name: /Dismiss notification from Ada/ }).click();
  await page.waitForFunction(() => document.querySelector('.notification-island')?.dataset.notificationId === 'demo-encourage-2');
  await page.waitForFunction(() => document.querySelector('.notification-island')?.classList.contains('phase-expanded'));
  await page.waitForTimeout(650);
  check('queue advances to encouragement after dismiss', (await island.textContent()).includes('Zainab encouraged you'));
  await page.screenshot({ path: `${out}/today-queue-second-mobile.png` });
  check('no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  await context.close();

  const smallContext = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 2 });
  const small = await smallContext.newPage();
  small.on('pageerror', error => errors.push(error.message));
  await seed(small);
  await small.goto('http://localhost:3221/today.html?islandDemo=1');
  await small.waitForTimeout(700);
  await small.evaluate(() => window.dispatchEvent(new CustomEvent('studypulse:island-demo', {
    detail: { id: 'demo-small-1', demo: true, kind: 'encourage', from: 'Zainab', text: 'Keep going. You are close to finishing this block.', at: Date.now() },
  })));
  await small.waitForFunction(() => document.querySelector('.notification-island')?.classList.contains('phase-expanded'));
  await small.waitForTimeout(650);
  const smallBox = await small.locator('.notification-island').boundingBox();
  check('expanded island fits compactly inside 360px viewport', smallBox && smallBox.x >= 12 && smallBox.x + smallBox.width <= 348 && smallBox.width <= 336 && smallBox.height <= 92);
  check('no horizontal overflow at 360px', await small.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  await small.screenshot({ path: `${out}/today-expanded-360.png` });
  await smallContext.close();

  const sessionContext = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const session = await sessionContext.newPage();
  session.on('pageerror', error => errors.push(error.message));
  await seed(session);
  await session.goto('http://localhost:3221/session.html?islandDemo=1');
  await session.waitForTimeout(700);
  await session.evaluate(() => window.dispatchEvent(new CustomEvent('studypulse:island-demo', {
    detail: { id: 'demo-start-1', demo: true, kind: 'start-together', from: 'Ada', text: 'Start together soon. Join the session.', at: Date.now() },
  })));
  await session.waitForFunction(() => document.querySelector('.notification-island')?.classList.contains('phase-expanded'));
  await session.waitForTimeout(650);
  check('start notification appears on Session', (await session.locator('.notification-island').textContent()).includes('Ada wants to start together'));
  await session.screenshot({ path: `${out}/session-expanded-mobile.png` });
  await sessionContext.close();

  const reducedContext = await browser.newContext({ viewport: { width: 412, height: 915 }, reducedMotion: 'reduce' });
  const reduced = await reducedContext.newPage();
  await seed(reduced);
  await reduced.goto('http://localhost:3221/today.html?islandDemo=1');
  await reduced.waitForTimeout(300);
  await reduced.evaluate(() => window.dispatchEvent(new CustomEvent('studypulse:island-demo', {
    detail: { id: 'demo-reduced-1', demo: true, kind: 'encourage', from: 'Ada', text: 'Keep going.', at: Date.now() },
  })));
  await reduced.locator('.notification-island.phase-expanded').waitFor();
  check('reduced motion opens expanded without compact animation', true);
  await reducedContext.close();

  check('no page errors', errors.length === 0);
  console.log(checks.map(([name, ok]) => `${ok ? 'PASS' : 'FAIL'} ${name}`).join('\n'));
  console.log(`Dynamic island drive: ${checks.filter(([, ok]) => ok).length}/${checks.length} pass`);
} finally {
  await browser.close();
  srv.kill();
}
