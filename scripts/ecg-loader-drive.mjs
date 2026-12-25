import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

// ECG loader proof: dark screen, lime pulse line drawing like a progress
// bar on every page load, traveling segment, reduced-motion static line.
const port = 3221;
const server = spawn('node', ['scripts/serve-static.mjs', String(port)], { cwd: process.cwd(), stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const dir = '/home/hatch/workspace/your_files/studypulse-ecg-loader';
await mkdir(dir, { recursive: true });
let checks = 0;
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, x); if (!c) process.exitCode = 1; else checks++; };
const state = page => page.evaluate(() => {
  const boot = document.querySelector('.boot-screen');
  const progress = document.querySelector('.boot-ecg-progress');
  const travel = document.querySelector('.boot-ecg-travel');
  return {
    boot: Boolean(boot),
    bg: boot ? getComputedStyle(boot).backgroundColor : null,
    bar: document.querySelectorAll('.boot-bar').length,
    offset: progress ? parseFloat(getComputedStyle(progress).strokeDashoffset) : null,
    progressStroke: progress ? getComputedStyle(progress).stroke : null,
    travelAnim: travel ? getComputedStyle(travel).animationName : null,
    travelDisplay: travel ? getComputedStyle(travel).display : null,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
});
try {
  for (let i = 0; i < 40; i++) { try { const r = await fetch(`http://localhost:${port}`); if (r.ok) break; } catch {} await wait(400); }
  const browser = await chromium.launch({ executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));

  // Frames from a fresh mobile load.
  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'commit' });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
  const frames = [];
  for (const [delay, name] of [[60, 'frame-1-pulse-start'], [220, 'frame-2-pulse-drawing'], [300, 'frame-3-pulse-nearly-there']]) {
    await wait(delay);
    const s = await state(page);
    frames.push(s);
    console.log(name, JSON.stringify(s));
    await page.screenshot({ path: `${dir}/${name}.png` });
  }
  ok('dark boot screen, no old bar', frames.some(f => f.boot && f.bg === 'rgb(23, 23, 25)') && frames.every(f => f.bar === 0));
  ok('lime progress line drawing (offset falling)', frames[0].offset > frames[2].offset, `${frames[0].offset} -> ${frames[2].offset}`);
  ok('traveling segment animating', frames.some(f => f.travelAnim?.includes('bootEcgTravel')));
  ok('no mobile overflow during load', frames.every(f => f.overflow <= 0));
  await page.waitForFunction(() => !document.querySelector('.boot-screen'), null, { timeout: 5000 });
  ok('loader clears after load', true);
  await wait(1400);
  await page.screenshot({ path: `${dir}/frame-4-landing-after-loader.png` });

  // Every dedicated page shows the ECG loader, then clears.
  await page.evaluate(() => localStorage.setItem('studypulse-v2', JSON.stringify({
    profile: { name: 'Loader Test', email: '', guest: true, createdAt: Date.now() },
  })));
  for (const file of ['today.html', 'circle.html', 'session.html', 'board.html', 'progress.html', 'diagnostic.html']) {
    await page.goto(`http://localhost:${port}/${file}`, { waitUntil: 'commit' });
    let saw = null;
    for (let i = 0; i < 30 && !saw?.boot; i++) { await wait(40); saw = await state(page).catch(() => null); }
    ok(`${file} shows ECG loader`, Boolean(saw?.boot && saw.bar === 0 && saw.progressStroke), JSON.stringify(saw));
    await page.waitForFunction(() => !document.querySelector('.boot-screen'), null, { timeout: 6000 }).catch(() => {});
    ok(`${file} loader clears, stays on page`, await page.locator('.boot-screen').count() === 0 && new URL(page.url()).pathname === `/${file}`);
  }

  // Reduced motion: full static line, no traveler/head, clears fast.
  const rctx = await browser.newContext({ viewport: { width: 412, height: 915 }, reducedMotion: 'reduce' });
  const rpage = await rctx.newPage();
  await rpage.goto(`http://localhost:${port}/index.html`, { waitUntil: 'commit' });
  let rs = null;
  for (let i = 0; i < 40 && !(rs?.boot && rs.bg === 'rgb(23, 23, 25)'); i++) { await wait(30); rs = await state(rpage).catch(() => null); }
  console.log('reduced-motion', JSON.stringify(rs));
  if (rs?.boot) await rpage.screenshot({ path: `${dir}/frame-5-reduced-motion-static.png` });
  ok('reduced motion static full line', Boolean(rs?.boot && rs.offset === 0 && rs.travelDisplay === 'none'));
  await rpage.waitForFunction(() => !document.querySelector('.boot-screen'), null, { timeout: 5000 });
  ok('reduced motion loader clears', true);

  ok('no page errors', errors.length === 0, errors.join(' | '));
  console.log(`ecg loader drive: ${checks} checks passed`);
  await browser.close();
} finally { server.kill(); }
