import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

const out = '/home/hatch/workspace/your_files/studypulse-mobile-chart';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], { env: { ...process.env, PORT: '3261' }, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch({ executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome', args: ['--no-sandbox'] });
const checks = [];
const check = (name, ok, detail = '') => { checks.push(name); if (!ok) throw new Error(`FAIL: ${name} ${detail}`); console.log('ok', name, detail); };

try {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/ai', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ mode: 'gemini', text: 'Atomic radius falls as nuclear charge rises.', trap: 'Radius does not grow across a period.', question: { q: 'Why does radius fall?', options: ['Nuclear charge rises', 'Mass falls', 'Shells vanish', 'Electrons stop'], answer: 0, why: 'Stronger pull.' } }) }));
  await page.route('**/*.convex.cloud/**', route => route.abort());
  await page.goto('http://localhost:3261/index.html');
  await page.evaluate(() => {
    localStorage.clear();
    const now = new Date();
    const atDay = (daysAgo, hour) => { const d = new Date(now); d.setDate(now.getDate() - daysAgo); d.setHours(hour, 0, 0, 0); return d.getTime(); };
    const sessionsList = [
      ...Array.from({ length: 10 }, (_, i) => ({ id: `today-${i}`, at: atDay(0, 6 + i), topic: 'Atomic Theory', course: 'CHM101', minutes: 3, correct: 1, answered: 2, score: 50, energy: i % 2 ? 5 : 3, stress: i % 2 ? 1 : 3, fuzzy: 'Atomic size', reflection: 'Charge pulls electrons closer' })),
      { id: 'yesterday', at: atDay(1, 10), topic: 'Atomic Theory', course: 'CHM101', minutes: 20, correct: 4, answered: 5, score: 80, energy: 4, stress: 2 },
      { id: 'old', at: atDay(8, 10), topic: 'Old topic', course: 'CHM101', minutes: 99, correct: 9, answered: 9, score: 100, energy: 5, stress: 1 },
    ];
    localStorage.setItem('studypulse-v2', JSON.stringify({
      profile: { name: 'Guest student', email: '', guest: true }, lastProfileName: 'Guest student', onboarded: true,
      course: 'CHM101', topic: 'Atomic Theory', style: 'step-by-step', confidence: 3, energy: 3, sleep: 7, stress: 2, timeAvailable: 30,
      materialText: 'Atomic radius decreases across a period because nuclear charge increases in the same shell and pulls electrons closer. '.repeat(4),
      materialName: 'notes.pdf', materialSource: 'upload', aiConsent: true,
      diagAnswers: {}, diagReport: { weakTopics: ['Atomic radius'] },
      plan: { minutes: 10, intensity: 'deep', difficultyStart: 1, why: ['Read weak parts first.'] },
      diagnosticSavedAt: Date.now(), sessionsList, resources: [], boardMarks: {}, pendingBoardMarks: [],
      fuzzy: 'How atoms are tiny and still react', reflection: 'Charge pulls electrons closer',
    }));
  });

  for (const width of [360, 390, 412]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('http://localhost:3261/session.html');
    await page.waitForFunction(() => document.body.textContent.includes('Read your own material'));
    await page.waitForTimeout(950);
    const m = await page.evaluate(() => {
      const rect = el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width }; };
      const hero = document.querySelector('.session-hero');
      const inside = el => { const r = rect(el), h = rect(hero); return r.left >= h.left - 1 && r.right <= h.right + 1 && r.left >= -1 && r.right <= innerWidth + 1; };
      return {
        innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        hero: rect(hero),
        purposeInside: inside(document.querySelector('.session-hero .page-purpose')),
        steps: [...document.querySelectorAll('.session-steps li')].map(el => ({ text: el.textContent.trim(), ...rect(el), inside: inside(el) })),
        metaInside: [...document.querySelectorAll('.session-meta span')].every(inside),
        timerInside: inside(document.querySelector('.session-timer-panel')),
        panelStartInside: inside([...document.querySelectorAll('.session-timer-actions .btn')].find(el => el.textContent.includes('Start 10 min session'))),
        floating: rect(document.querySelector('.floating-cta')),
        floatingText: document.querySelector('.floating-cta')?.textContent.trim(),
      };
    });
    console.log(width, JSON.stringify(m));
    check(`${width} session no horizontal overflow`, m.scrollWidth <= width + 1);
    check(`${width} intro and meta inside hero`, m.purposeInside && m.metaInside);
    check(`${width} Read Practice Reflect pills inside hero`, m.steps.length === 3 && m.steps.every(s => s.inside));
    check(`${width} timer and panel Start inside hero`, m.timerInside && m.panelStartInside);
    check(`${width} floating Start inside viewport`, m.floating.left >= 0 && m.floating.right <= width + 1, JSON.stringify(m.floating));
    if (width === 360) await page.locator('.session-hero').screenshot({ path: `${out}/session-hero-360.png` });
    if (width === 412) await page.screenshot({ path: `${out}/session-412.png` });
  }

  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto('http://localhost:3261/progress.html');
  await page.waitForFunction(() => document.body.textContent.includes('Last 7 days'));
  await page.waitForTimeout(950);
  const progress = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    bars: [...document.querySelectorAll('.progress-bar-wrap')].map(el => ({ title: el.title, text: el.textContent.replace(/\s+/g, ' ').trim() })),
    foot: document.querySelector('.progress-chart-foot')?.textContent.replace(/\s+/g, ' ').trim(),
    trendLabels: [...document.querySelectorAll('.progress-trend-card svg text')].map(el => el.textContent.trim()),
    trendPoints: document.querySelectorAll('.progress-trend-card svg circle').length,
  }));
  console.log('progress', JSON.stringify(progress));
  check('progress exactly seven day bars', progress.bars.length === 7);
  check('progress day titles unique', new Set(progress.bars.map(b => b.title.split(':')[0])).size === 7);
  check('ten today sessions merged into one 30m bar', progress.bars.at(-1).text.startsWith('30m') && progress.bars.at(-1).title.includes('10 sessions'));
  check('old eighth day excluded from chart total practice', progress.foot.includes('14/25 practice correct'));
  check('energy stress one point pair per active day', progress.trendLabels.length === 2 && new Set(progress.trendLabels).size === 2 && progress.trendPoints === 4);
  check('progress no horizontal overflow', progress.scrollWidth <= 413);
  await page.locator('.progress-chart-panel').screenshot({ path: `${out}/progress-chart-412.png` });
  await page.locator('.progress-trend-card').scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await page.locator('.progress-trend-card').screenshot({ path: `${out}/progress-trend-412.png` });

  for (const route of ['today', 'circle', 'board', 'diagnostic', 'progress', 'session']) {
    await page.setViewportSize({ width: 360, height: 844 });
    await page.goto(`http://localhost:3261/${route}.html`);
    await page.waitForTimeout(950);
    const audit = await page.evaluate(() => {
      const hero = document.querySelector('.page-hero');
      const bad = hero ? [...hero.querySelectorAll('button, .pill, .session-meta span, .board-kind-row button, .circle-hero-stats > div, .diagnostic-steps li')]
        .filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.left < -1 || r.right > innerWidth + 1); })
        .map(el => el.textContent.trim().slice(0, 50)) : [];
      return { scrollWidth: document.documentElement.scrollWidth, bad };
    });
    console.log('audit', route, JSON.stringify(audit));
    check(`${route} hero pills and buttons fit 360`, audit.scrollWidth <= 361 && audit.bad.length === 0, JSON.stringify(audit));
  }
  check('no page errors', errors.length === 0, errors.join('; '));
  console.log(`Mobile chart drive ${checks.length}/${checks.length} pass`);
} finally {
  await browser.close();
  srv.kill();
}
