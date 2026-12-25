import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
const port = 3217;
const server = spawn('node', ['scripts/serve-static.mjs', String(port)], { cwd: process.cwd(), stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
const ok = (name, cond, extra = '') => { console.log(cond ? 'PASS' : 'FAIL', name, extra); if (!cond) process.exitCode = 1; else checks++; };
const shotDir = '/home/hatch/workspace/your_files/studypulse-landing-lively';
await mkdir(shotDir, { recursive: true });
try {
  for (let i = 0; i < 40; i++) { try { const r = await fetch(`http://localhost:${port}`); if (r.ok) break; } catch {} await wait(400); }
  const browser = await chromium.launch({ executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome', args: ['--no-sandbox'] });
  const errors = [];
  for (const [label, width, height] of [['mobile', 412, 915], ['desktop', 1440, 1000]]) {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'networkidle' });
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.reload({ waitUntil: 'networkidle' });
    await wait(3400); // let entrance + underline draw finish
    const g = await page.evaluate(() => {
      const r = s => { const b = document.querySelector(s)?.getBoundingClientRect(); return b && { top: b.top, bottom: b.bottom, left: b.left, right: b.right, width: b.width, height: b.height }; };
      const hl = document.querySelector('.landing-hero h1 .hl');
      const after = getComputedStyle(hl, '::after');
      const logoI = getComputedStyle(document.querySelector('header.top .logo i'));
      const cap = document.querySelector('.slide-caption');
      return {
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        stage: r('.slide-stage'), bar: r('.slide-bar'), caption: r('.slide-caption'), controls: r('.slide-controls'),
        captionText: cap?.innerText, captionPosition: getComputedStyle(cap).position,
        hlAnimation: after.animationName, hlTransform: after.transform,
        logoAnimation: logoI.animationName,
        riseDelays: [...document.querySelectorAll('.landing-rise')].map(e => getComputedStyle(e).animationDelay),
        headerBackdrop: getComputedStyle(document.querySelector('header.top')).backdropFilter,
      };
    });
    console.log(label, JSON.stringify(g));
    ok(`${label} no overflow`, g.overflow <= 0);
    ok(`${label} caption below photo, no overlap`, g.caption.top >= g.stage.bottom - 1 && g.bar.top >= g.stage.bottom - 1 && g.captionPosition === 'static');
    ok(`${label} controls below photo`, g.controls.top >= g.stage.bottom - 1);
    ok(`${label} underline draw+shimmer, drawn`, /hlDraw/.test(g.hlAnimation) && /hlShimmer/.test(g.hlAnimation) && (g.hlTransform === 'none' || /matrix\(1,/.test(g.hlTransform)), g.hlAnimation + ' ' + g.hlTransform);
    ok(`${label} logo pulse + staggered delays`, g.logoAnimation === 'logoPulse' && new Set(g.riseDelays).size >= 5, g.riseDelays.join(','));
    ok(`${label} no glass header`, g.headerBackdrop === 'none', g.headerBackdrop);
    await page.screenshot({ path: `${shotDir}/landing-${label}.png` });
    await page.locator('.slideshow').screenshot({ path: `${shotDir}/slideshow-${label}.png` });
    const before = g.captionText;
    await page.getByRole('button', { name: 'Next photo' }).click(); await wait(600);
    const afterText = await page.locator('.slide-caption').innerText();
    ok(`${label} next changes caption`, afterText !== before, afterText.replace(/\n/g, ' / '));
    await page.locator('.slideshow').screenshot({ path: `${shotDir}/slideshow-next-${label}.png` });
    await ctx.close();
  }
  // Reduced motion: everything settled, underline fully drawn, no pulse
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload({ waitUntil: 'networkidle' }); await wait(400);
  const rm = await page.evaluate(() => {
    const hl = document.querySelector('.landing-hero h1 .hl');
    const after = getComputedStyle(hl, '::after');
    return {
      hlAnimation: after.animationName, hlTransform: after.transform, hlBg: after.backgroundColor,
      logoAnimation: getComputedStyle(document.querySelector('header.top .logo i')).animationName,
      h1Opacity: getComputedStyle(document.querySelector('.landing-rise-3')).opacity,
      captionTop: document.querySelector('.slide-caption').getBoundingClientRect().top,
      stageBottom: document.querySelector('.slide-stage').getBoundingClientRect().bottom,
    };
  });
  console.log('reduced', JSON.stringify(rm));
  ok('reduced motion: no animation, underline drawn, text visible',
    rm.hlAnimation === 'none' && rm.logoAnimation === 'none' && rm.h1Opacity === '1' &&
    (rm.hlTransform === 'none' || /matrix\(1,/.test(rm.hlTransform)) && rm.captionTop >= rm.stageBottom - 1);
  await page.screenshot({ path: `${shotDir}/landing-reduced-mobile.png` });
  await ctx.close();
  ok('no page errors', errors.length === 0, errors.join(' | '));
  console.log(`landing lively drive: ${checks} checks passed`);
  await browser.close();
} finally { server.kill(); }
