import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
const port = 3211;
const server = spawn('node', ['scripts/serve-static.mjs', String(port)], { cwd: process.cwd(), stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
const ok = (name, cond, extra = '') => { console.log(cond ? 'PASS' : 'FAIL', name, extra); if (!cond) process.exitCode = 1; else checks++; };
const shotDir = '/home/hatch/workspace/your_files/studypulse-premium';
await mkdir(shotDir, { recursive: true });
try {
  for (let i = 0; i < 40; i++) { try { const r = await fetch(`http://localhost:${port}`); if (r.ok) break; } catch {} await wait(400); }
  const browser = await chromium.launch({ executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome', args: ['--no-sandbox'] });
  const errors = [];

  for (const [label, width, height] of [['mobile', 412, 850], ['desktop', 1440, 1000]]) {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const page = await ctx.newPage();
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const pseudoBg = sel => page.evaluate(s => {
      const el = document.querySelector(s);
      return el ? getComputedStyle(el, '::before').backgroundImage : 'missing';
    }, sel);
    const navGap = () => page.evaluate(() => {
      const nav = document.querySelector('.bottom-nav')?.getBoundingClientRect();
      const cta = document.querySelector('.floating-cta')?.getBoundingClientRect();
      if (!nav) return { nav: false };
      return { nav: true, navBottom: nav.bottom, gap: cta ? nav.top - cta.bottom : null, ctaH: cta?.height ?? null };
    });

    await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'networkidle' });
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.reload({ waitUntil: 'networkidle' }); await wait(900);
    ok(`${label} landing no overflow, no pill/CTA`, await overflow() <= 0 && await page.locator('.bottom-nav').count() === 0 && await page.locator('.floating-cta').count() === 0);
    ok(`${label} landing how/features faint photo bg`, /study-6684551/.test(await pseudoBg('#how')) && /study-7777667/.test(await pseudoBg('#features')), `${await pseudoBg('#how')} | ${await pseudoBg('#features')}`);
    ok(`${label} signin form has no bg photo`, (await pseudoBg('#signin')) === 'none');
    await page.screenshot({ path: `${shotDir}/landing-${label}.png` });
    await page.locator('#how').scrollIntoViewIfNeeded(); await wait(500);
    await page.screenshot({ path: `${shotDir}/landing-how-${label}.png` });
    await page.locator('#features').scrollIntoViewIfNeeded(); await wait(500);
    await page.screenshot({ path: `${shotDir}/landing-features-${label}.png` });

    // Demo entry if present, else guest.
    await page.evaluate(() => window.scrollTo(0, 0)); await wait(300);
    const demoBtn = page.getByRole('button', { name: /demo|enter/i }).first();
    if (await demoBtn.count()) { await demoBtn.click().catch(() => {}); await wait(800); }
    if (new URL(page.url()).pathname === '/index.html') {
      await page.getByRole('button', { name: 'Continue as guest' }).first().click(); await wait(800);
    }
    ok(`${label} entered app on today.html`, new URL(page.url()).pathname === '/today.html', page.url());

    const pages = [
      ['today', '.today-hero', /study-8199602/],
      ['circle', '.circle-hero', /study-5940844/],
      ['session', '.session-hero', /study-7777667/],
      ['board', '.board-hero', null],
      ['progress', '.progress-hero', null],
      ['diagnostic', '.hero', null],
    ];
    for (const [name, heroSel, bgRe] of pages) {
      await page.goto(`http://localhost:${port}/${name}.html`, { waitUntil: 'networkidle' }); await wait(750);
      const bg = await pseudoBg(heroSel);
      if (bgRe) ok(`${label} ${name} faint photo bg`, bgRe.test(bg), bg);
      else ok(`${label} ${name} hero no bg photo`, bg === 'none' || bg === 'missing', bg);
      const g = await navGap();
      ok(`${label} ${name} no overflow, nav in viewport, CTA gap`, await overflow() <= 0 && g.nav && g.navBottom <= height + 1 && (g.gap === null || g.gap >= 8), JSON.stringify(g));
      await page.screenshot({ path: `${shotDir}/${name}-${label}.png` });
    }
    await ctx.close();
  }
  ok('no console/page/network errors', errors.length === 0, errors.join(' | '));
  console.log(`premium drive: ${checks} checks passed`);
  await browser.close();
} finally { server.kill(); }
