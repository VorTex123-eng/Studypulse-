import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
const port = 3219;
const server = spawn('node', ['scripts/serve-static.mjs', String(port)], { cwd: process.cwd(), stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const dir = '/home/hatch/workspace/your_files/studypulse-header-frames';
await mkdir(dir, { recursive: true });
let checks = 0;
const ok = (n, c, x = '') => { console.log(c ? 'PASS' : 'FAIL', n, x); if (!c) process.exitCode = 1; else checks++; };
try {
  for (let i = 0; i < 40; i++) { try { const r = await fetch(`http://localhost:${port}`); if (r.ok) break; } catch {} await wait(400); }
  const browser = await chromium.launch({ executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  const t0 = Date.now();
  await page.reload({ waitUntil: 'domcontentloaded' });
  const frames = [[1030, 'frame-1-boot-lifted'], [1630, 'frame-2-headline-rising'], [2430, 'frame-3-underline-drawing'], [3230, 'frame-4-dot-landed'], [4530, 'frame-5-settled-pulse']];
  const state = () => page.evaluate(() => {
    const hl = document.querySelector('.landing-hero h1 .hl');
    const after = getComputedStyle(hl, '::after');
    const dot = document.querySelector('.hl-dot');
    const logo = document.querySelector('header.top .logo i');
    return {
      boot: !!document.querySelector('.boot-screen'),
      line2Opacity: getComputedStyle(document.querySelector('.landing-rise-3')).opacity,
      hlTransform: after.transform, hlHeight: after.height,
      dotOpacity: dot ? getComputedStyle(dot).opacity : null,
      logoTransform: getComputedStyle(logo).transform,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  for (const [at, name] of frames) {
    const elapsed = Date.now() - t0;
    if (elapsed < at) await wait(at - elapsed);
    console.log(name, JSON.stringify(await state()));
    await page.screenshot({ path: `${dir}/${name}.png` });
  }
  const end = await state();
  ok('no overflow mobile', end.overflow <= 0, String(end.overflow));
  ok('dot visible settled', end.dotOpacity === '1');
  ok('underline drawn settled', end.hlTransform === 'none' || /matrix\(1,/.test(end.hlTransform), end.hlTransform);
  ok('no page errors', errors.length === 0, errors.join(' | '));
  console.log(`header frames drive: ${checks} checks passed`);
  await browser.close();
} finally { server.kill(); }
