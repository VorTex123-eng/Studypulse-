import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
const server = spawn('node', ['scripts/serve-static.mjs', '3200'], { cwd: process.cwd(), stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
const ok = (name, cond) => { console.log(cond ? 'PASS' : 'FAIL', name); if (!cond) process.exitCode = 1; else checks++; };
try {
  for (let i = 0; i < 40; i++) { try { const r = await fetch('http://localhost:3200'); if (r.ok) break; } catch {} await wait(500); }
  for (const file of ['index.html', 'today.html', 'circle.html', 'session.html', 'board.html', 'progress.html', 'diagnostic.html']) {
    const info = await stat(`out/${file}`).catch(() => null);
    ok(`actual exported file out/${file} exists`, Boolean(info?.isFile() && info.size > 1000));
  }
  const apiJoin = await fetch('http://localhost:3200/api/circle', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: 'DRIVE1', action: 'join', memberId: 'drive-1', name: 'Drive Student', topic: 'Limits', progress: 5 }),
  }).then(r => r.json());
  ok('static server mounts root /api/circle function', apiJoin.members?.some(m => m.name === 'Drive Student'));
  const apiAi = await fetch('http://localhost:3200/api/ai', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ topic: 'Limits', style: 'analogy' }),
  }).then(r => r.json());
  ok('static server mounts root /api/ai function', ['gemini', 'local-fallback'].includes(apiAi.mode));
  const browser = await chromium.launch({ executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  const errors = []; page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); }); page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://localhost:3200/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(120);
  ok('branded loading screen on first load', await page.locator('.boot-screen').count() >= 1);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1250);
  ok('loading screen clears, reveal applied', await page.locator('.boot-screen').count() === 0 && await page.locator('.reveal.in').count() >= 1);
  ok('compact header: menu only, no top nav/sign out', await page.getByRole('button', { name: 'Open navigation menu' }).isVisible() && await page.locator('header').getByRole('button', { name: 'Sign out' }).count() === 0);
  ok('landing: no bottom pill, no floating CTA before sign in', await page.locator('.bottom-nav').count() === 0 && await page.locator('.floating-cta').count() === 0);
  ok('landing slideshow with real photos and caption', await page.locator('.slideshow img').count() === 4 && await page.locator('.slideshow img.on').isVisible() && (await page.locator('.slide-caption').innerText()).length > 5);
  const captionBefore = await page.locator('.slide-caption').innerText();
  await page.waitForTimeout(4500);
  ok('slideshow auto advances', (await page.locator('.slide-caption').innerText()) !== captionBefore);
  await page.locator('.slide-dots button').nth(2).click();
  await wait(300);
  ok('slideshow manual dots work', (await page.locator('.slide-caption').innerText()).includes('Short sessions'));
  let body = await page.locator('body').innerText();
  ok('landing informative: how it works, features, who for, sign in', /welcome to studypulse/i.test(body) && /four steps/i.test(body) && body.includes('A plan that fits today') && /who it is for/i.test(body) && body.includes('Continue with local profile') && body.includes('Continue as guest') && body.includes('Start free'));
  ok('no hardcoded demo users by default', !/\bAda\b/.test(body) && !/\bTunde\b/.test(body) && !/\bZainab\b/.test(body) && body.includes('Photos from Pexels'));
  ok('copy cleanup: no meta explanations or em dashes on welcome', !body.includes('Secondary actions') && !body.includes('Main sections') && !body.includes('No fake dashboard') && !body.includes('—'));
  await page.screenshot({ path: '/tmp/sp-welcome.png', fullPage: true });
  await page.goto('http://localhost:3200/circle.html', { waitUntil: 'networkidle' });
  await wait(600);
  ok('direct /circle.html signed out redirects to landing, no pill', new URL(page.url()).pathname === '/index.html' && /welcome to studypulse/i.test(await page.locator('body').innerText()) && await page.locator('.bottom-nav').count() === 0);
  // sign in local profile
  await page.getByPlaceholder('e.g. Eghosa').fill('Test Student');
  await page.getByPlaceholder('you@university.edu').fill('test@example.edu');
  await page.getByRole('button', { name: 'Continue with local profile' }).click();
  await wait(400);
  body = await page.locator('body').innerText();
  ok('sign in routes to Today, Add your materials but not blocking', new URL(page.url()).pathname === '/today.html' && body.includes('Add your materials') && body.includes('Course, topic and notes') && body.includes('side menu'));
  await page.goto('http://localhost:3200/board.html', { waitUntil: 'networkidle' });
  await wait(600);
  ok('direct /board.html before onboarding stays on Board with setup prompt', new URL(page.url()).pathname === '/board.html' && (await page.locator('body').innerText()).includes('Circle resource board') && (await page.locator('body').innerText()).includes('Add your materials'));
  await page.getByRole('button', { name: 'Open navigation menu' }).click();
  await wait(450);
  ok('drawer Diagnostic entry is secondary and labelled clearly', (await page.locator('.drawer').innerText()).includes('Diagnostic / Upload materials') && await page.locator('.drawer-diagnostic').getAttribute('href') === '/diagnostic.html');
  await page.locator('.drawer-diagnostic').click();
  await wait(700);
  body = await page.locator('body').innerText();
  ok('drawer Diagnostic loads diagnostic.html with upload importance copy', new URL(page.url()).pathname === '/diagnostic.html' && body.includes('Diagnostic / Upload materials') && body.includes('Upload your school materials') && body.includes('Four short steps') && body.includes('side menu'));
  // diagnostic
  await page.getByPlaceholder('e.g. MTH 101').fill('MTH 101');
  await page.locator('select').first().selectOption('Integration by Parts');
  await page.getByRole('button', { name: 'x', exact: true }).click();
  await page.getByRole('button', { name: '5', exact: true }).click();
  await page.getByRole('button', { name: '5√2', exact: true }).click();
  ok('diagnostic score 3/3', (await page.locator('body').innerText()).includes('3/3'));
  ok('modern segmented controls, no native range sliders', await page.locator('input[type=range]').count() === 0 && await page.locator('.segmented').count() >= 3 && await page.locator('.pill-stepper').count() === 2);
  await page.getByRole('button', { name: 'Energy: Full' }).click();
  await page.getByRole('button', { name: 'Stress: Calm' }).click();
  await page.getByRole('button', { name: 'Sleep last night: 8h' }).click();
  await page.getByRole('button', { name: 'Increase Time available' }).click();
  ok('segmented and stepper controls update with aria-pressed', await page.getByRole('button', { name: 'Energy: Full' }).getAttribute('aria-pressed') === 'true' && await page.getByRole('button', { name: 'Stress: Calm' }).getAttribute('aria-pressed') === 'true' && await page.getByRole('button', { name: 'Sleep last night: 8h' }).getAttribute('aria-pressed') === 'true');
  await page.getByPlaceholder(/Paste your notes/).fill('MTH 101 past question: integrate x sin x by parts. Show every step.');
  await wait(250);
  body = await page.locator('body').innerText();
  ok('material paste saved, short copy', body.includes('words') && !body.includes('Design stage') && !body.includes('Tomorrow the backend'));
  await page.locator('.floating-cta').click(); // Save and build plan, thumb CTA
  await wait(400);
  body = await page.locator('body').innerText();
  ok('adaptive plan built with save confirmation', /min/.test(body) && /your first plan/i.test(body) && /Saved at/.test(body) && body.includes('Material:'));
  await page.screenshot({ path: '/tmp/sp-onboarding.png', fullPage: true });
  // create first circle -> empty waiting state
  await page.getByRole('button', { name: 'Create my circle' }).click();
  await wait(1200);
  body = await page.locator('body').innerText();
  ok('empty circle waiting for peers, room code shown', body.includes('Waiting for peers') && body.includes('Copy invite') && !/\bAda\b/.test(body));
  ok('only you in circle', body.includes('Test Student (you)'));
  ok('circle is a dedicated /circle.html file, no Today content', new URL(page.url()).pathname === '/circle.html' && body.includes('Start together') && !body.includes('Where the gap is') && !/Good (morning|afternoon|evening), Test/.test(body));
  await page.locator('.bottom-nav a', { hasText: 'Today' }).click();
  await wait(600);
  body = await page.locator('body').innerText();
  ok('today is a dedicated /today.html file, no Circle or Session sections', new URL(page.url()).pathname === '/today.html' && !body.includes('Start together') && !body.includes('Micro-session'));
  ok('dashboard greeting + reality strip + focus', /Good (morning|afternoon|evening), Test/.test(body) && body.includes('One focus today') && /energy/i.test(body) && /sleep/i.test(body) && /stress/i.test(body));
  ok('pulse hero + adaptive plan + daily summary honest empty', /circle pulse/i.test(body) && /adaptive plan/i.test(body) && /daily summary/i.test(body) && body.includes('No finished sessions yet'));
  await page.screenshot({ path: '/tmp/sp-dashboard.png', fullPage: true });
  await page.locator('.bottom-nav a', { hasText: 'Today' }).click();
  await wait(600);
  await page.locator('.adjust-today summary').click(); await wait(300);
  body = await page.locator('body').innerText();
  ok('gap bars + circle activity + material on Today', body.includes('Where the gap is') && body.includes('Confidence gap') && body.includes('Circle activity') && body.includes('Your material'));
  await page.locator('.bottom-nav a', { hasText: 'Circle' }).click();
  await wait(600);
  await page.screenshot({ path: '/tmp/sp-circle-empty.png', fullPage: true });
  // drawer navigation + secondary actions inside
  await page.getByRole('button', { name: 'Open navigation menu' }).click();
  await wait(450);
  ok('side drawer secondary only: Diagnostic/actions, no main nav', await page.locator('.drawer.open').isVisible() && (await page.locator('.drawer').innerText()).includes('Test Student') && (await page.locator('.drawer').innerText()).includes('Diagnostic / Upload materials') && (await page.locator('.drawer').innerText()).includes('Export backup') && (await page.locator('.drawer').innerText()).includes('Sign out') && await page.locator('.drawer-nav').count() === 0);
  await page.screenshot({ path: '/tmp/sp-drawer.png' });
  await page.keyboard.press('Escape');
  await wait(450);
  ok('drawer closes on Esc', await page.locator('.drawer.open').count() === 0);
  ok('bottom pill links real routes: 5 destinations, Circle active', await page.locator('.bottom-nav').isVisible() && await page.locator('.bottom-nav a').count() === 5 && (await page.locator('.bottom-nav a').evaluateAll(els => els.map(e => e.getAttribute('href')))).join(',') === '/today.html,/circle.html,/session.html,/board.html,/progress.html' && await page.locator('.bottom-nav a.on').innerText().then(t => t.includes('Circle')));
  const navViaDrawer = async (label) => {
    await page.locator('.bottom-nav a', { hasText: label }).click();
    await wait(500);
  };
  // board empty state
  await navViaDrawer('Board');
  body = await page.locator('body').innerText();
  ok('board dedicated /board.html file', new URL(page.url()).pathname === '/board.html' && body.includes('Circle resource board') && !body.includes('Start together') && !body.includes('Micro-session'));
  ok('resource board empty state', body.includes('Board is empty'));
  await page.getByPlaceholder('Title / question text').fill('My first past question');
  await page.locator('.floating-cta').click(); // Add to board
  await wait(600);
  ok('first resource added by user', (await page.locator('body').innerText()).includes('My first past question'));
  // progress empty before session
  await navViaDrawer('Progress');
  body = await page.locator('body').innerText();
  ok('progress dedicated /progress.html file', new URL(page.url()).pathname === '/progress.html' && !body.includes('Circle resource board'));
  ok('progress empty, no fake streak/chart', /no sessions yet/i.test(body) && body.includes('your chart will show here'));
  await page.goBack();
  await wait(600);
  ok('browser back returns to /board.html file', new URL(page.url()).pathname === '/board.html' && (await page.locator('body').innerText()).includes('Circle resource board'));
  await page.goForward();
  await wait(600);
  ok('browser forward returns to /progress.html file', new URL(page.url()).pathname === '/progress.html');
  // session
  await navViaDrawer('Circle');
  ok('floating CTA is Start session together on circle', (await page.locator('.floating-cta').innerText()).includes('Start session together'));
  await page.getByRole('button', { name: 'Open navigation menu' }).click();
  await wait(420);
  await page.locator('.drawer-actions button', { hasText: 'Short session (60s)' }).click();
  await wait(1500);
  body = await page.locator('body').innerText();
  ok('session dedicated /session.html file, timer survived route change', new URL(page.url()).pathname === '/session.html' && body.includes('Micro-session') && !body.includes('Start together') && !body.includes('Where the gap is'));
  ok('session timer running', /00:5\d/.test(body));
  ok('explain loaded with mode label', body.includes('Integration by parts trades') && body.includes('Explanation'));
  await page.screenshot({ path: '/tmp/sp-session.png', fullPage: true });
  await page.getByRole('button', { name: '−x cos x + sin x + C', exact: true }).click();
  await wait(300);
  body = await page.locator('body').innerText();
  ok('correct feedback + difficulty up', body.includes('Correct.') && body.includes('difficulty 3'));
  await page.getByPlaceholder('The part I still cannot explain without notes…').fill('Choosing u when both look algebraic');
  ok('floating CTA becomes Finish session', (await page.locator('.floating-cta').innerText()).includes('Finish session'));
  await page.locator('.floating-cta').click();
  await wait(500);
  body = await page.locator('body').innerText();
  ok('progress from actual session only', body.includes('1 session.') && body.includes('Session history') && body.includes('Choosing u when both look algebraic'));
  await page.screenshot({ path: '/tmp/sp-progress.png', fullPage: true });
  // returning user goes dashboard
  await page.goto('http://localhost:3200/today.html', { waitUntil: 'networkidle' });
  await wait(700);
  body = await page.locator('body').innerText();
  ok('returning user direct /today.html straight to dashboard', new URL(page.url()).pathname === '/today.html' && /Good (morning|afternoon|evening), Test/.test(body) && /daily summary/i.test(body) && !/welcome to studypulse/i.test(body));
  await page.goto('http://localhost:3200/index.html#progress', { waitUntil: 'networkidle' });
  await wait(700);
  ok('old hash link maps to dedicated /progress.html file', new URL(page.url()).pathname === '/progress.html' && (await page.locator('body').innerText()).includes('Session history'));
  await page.goto('http://localhost:3200/session.html', { waitUntil: 'networkidle' });
  await wait(600);
  ok('direct /session.html dedicated only', new URL(page.url()).pathname === '/session.html' && (await page.locator('body').innerText()).includes('Micro-session') && !(await page.locator('body').innerText()).includes('Circle resource board'));
  // sign out -> welcome
  await page.getByRole('button', { name: 'Open navigation menu' }).click();
  await wait(420);
  await page.locator('.drawer-actions button', { hasText: 'Sign out' }).click();
  await wait(400);
  ok('sign out returns to landing route with no pill or floating CTA', new URL(page.url()).pathname === '/index.html' && /welcome to studypulse/i.test(await page.locator('body').innerText()) && await page.locator('.bottom-nav').count() === 0 && await page.locator('.floating-cta').count() === 0);
  // guest path
  await page.locator('#signin').getByRole('button', { name: 'Continue as guest' }).click();
  await wait(400);
  ok('guest routes to Today with Diagnostic banner and bottom pill visible', new URL(page.url()).pathname === '/today.html' && (await page.locator('body').innerText()).includes('Add your materials') && await page.locator('.bottom-nav').isVisible());
  // demo mode explicit only
  await page.goto('http://localhost:3200/index.html?demo=true', { waitUntil: 'networkidle' });
  await wait(600);
  body = await page.locator('body').innerText();
  ok('demo mode explicit routes to /today.html?demo=true with labelled peers', new URL(page.url()).pathname === '/today.html' && body.includes('Demo mode') && body.includes('Ada'));

  // Visibly dedicated pages: mobile demo screenshots for every bottom-pill route.
  const dp = await ctx.newPage();
  await dp.setViewportSize({ width: 412, height: 850 });
  const distinctPages = [
    ['today', 'Today', '.today-hero', 'DAILY DASHBOARD'],
    ['circle', 'Circle', '.circle-hero', 'Start together'],
    ['session', 'Session', '.session-hero', 'Micro-session'],
    ['board', 'Board', '.board-hero', 'Circle resource board'],
    ['progress', 'Progress', '.progress-hero', 'Progress that respects the human'],
  ];
  const heroSignatures = [];
  for (const [route, label, heroSelector, purpose] of distinctPages) {
    await dp.goto(`http://localhost:3200/${route}.html?demo=true`, { waitUntil: 'networkidle' });
    await wait(650);
    const pageBody = await dp.locator('body').innerText();
    const overflow = await dp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const signature = await dp.locator(heroSelector).evaluate(el => {
      const cs = getComputedStyle(el);
      return [cs.backgroundColor, cs.backgroundImage.slice(0, 32), Math.round(el.getBoundingClientRect().height)].join('|');
    });
    heroSignatures.push(signature);
    ok(`mobile /${route} visibly dedicated: title, hero, breadcrumb, active pill, no overflow`,
      await dp.title() === `${label} | StudyPulse` &&
      await dp.locator(`${heroSelector} h1`).innerText() === label &&
      pageBody.includes(purpose) &&
      await dp.locator('.page-breadcrumb b').innerText() === label.toUpperCase() &&
      await dp.locator('.bottom-nav a.on span').innerText() === label &&
      await dp.locator(`main[data-page="${route}"]`).count() === 1 &&
      overflow <= 0);
    await dp.screenshot({ path: `/tmp/sp-mobile-${route}.png` });
  }
  ok('five section heroes have distinct visual signatures', new Set(heroSignatures).size === 5);
  await dp.close();
  // mobile fresh
  const mp = await ctx.newPage();
  await mp.setViewportSize({ width: 412, height: 850 });
  await mp.goto('http://localhost:3200/index.html', { waitUntil: 'networkidle' });
  await mp.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await mp.reload({ waitUntil: 'networkidle' });
  await mp.waitForTimeout(1000);
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok('mobile 412 landing no overflow, no pill, no floating CTA, slideshow visible', overflow <= 0 && await mp.locator('.bottom-nav').count() === 0 && await mp.locator('.floating-cta').count() === 0 && await mp.locator('.slideshow').isVisible());
  await mp.screenshot({ path: '/tmp/sp-mobile-welcome.png', fullPage: true });
  // mobile dashboard: compact header + thumb CTA + drawer
  await mp.locator('#signin').getByRole('button', { name: 'Continue as guest' }).click();
  await wait(700);
  ok('mobile guest lands Today, Diagnostic does not block', new URL(mp.url()).pathname === '/today.html' && (await mp.locator('body').innerText()).includes('Add your materials'));
  await mp.getByRole('button', { name: 'Open navigation menu' }).click();
  await wait(500);
  await mp.screenshot({ path: '/tmp/sp-mobile-drawer-diagnostic.png' });
  ok('mobile drawer shows Diagnostic / Upload materials', await mp.locator('.drawer.open').isVisible() && (await mp.locator('.drawer').innerText()).includes('Diagnostic / Upload materials') && (await mp.locator('.drawer').innerText()).includes('Add your course'));
  await mp.locator('.drawer-diagnostic').click();
  await wait(800);
  const diagCta = await mp.locator('.floating-cta').boundingBox();
  const diagNav = await mp.locator('.bottom-nav').boundingBox();
  const diagLabels = await mp.locator('.bottom-nav a span').allInnerTexts();
  ok('mobile guest on dedicated /diagnostic.html file', new URL(mp.url()).pathname === '/diagnostic.html');
  ok('mobile diagnostic: bottom pill visible 5 destinations, compact CTA above with gap', await mp.locator('.bottom-nav').isVisible() && diagLabels.join(',') === 'Today,Circle,Session,Board,Progress' && diagCta && diagNav && diagCta.height <= 64 && diagCta.width < 412 - 28 && diagNav.y - (diagCta.y + diagCta.height) >= 10 && diagNav.y + diagNav.height <= 850);
  await mp.locator('.pill-stepper').first().scrollIntoViewIfNeeded();
  await wait(350);
  ok('mobile constraints use segmented and pill steppers', await mp.locator('input[type=range]').count() === 0 && await mp.locator('.segmented').count() >= 3 && await mp.locator('.pill-stepper').count() === 2);
  await mp.screenshot({ path: '/tmp/sp-mobile-diagnostic.png' });
  await mp.screenshot({ path: '/tmp/sp-mobile-constraints.png' });
  await mp.getByPlaceholder('e.g. MTH 101').fill('MTH 101');
  await mp.locator('input[type=file]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Integration by parts notes from my own material for revision.') });
  await wait(500);
  ok('material file upload stored locally', (await mp.locator('body').innerText()).includes('notes.txt'));
  await mp.locator('select').first().selectOption('Integration by Parts');
  await mp.locator('.floating-cta').click();
  await wait(600);
  await mp.getByRole('button', { name: 'Create my circle' }).click();
  await wait(900);
  const mOverflow = await mp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const ctaBox = await mp.locator('.floating-cta').boundingBox();
  const navBox = await mp.locator('.bottom-nav').boundingBox();
  ok('mobile 412 /circle.html file no overflow, compact CTA above bottom pill', new URL(mp.url()).pathname === '/circle.html' && mOverflow <= 0 && ctaBox && navBox && ctaBox.height <= 64 && navBox.y - (ctaBox.y + ctaBox.height) >= 10 && navBox.y > 730 && await mp.locator('.bottom-nav a').count() === 5);
  ok('mobile header compact, no sign out on top', await mp.locator('header').getByRole('button', { name: 'Sign out' }).count() === 0 && await mp.getByRole('button', { name: 'Open navigation menu' }).isVisible());
  await mp.screenshot({ path: '/tmp/sp-mobile-dashboard.png' });
  await mp.getByRole('button', { name: 'Open navigation menu' }).click();
  await wait(500);
  await mp.screenshot({ path: '/tmp/sp-mobile-drawer.png' });
  ok('mobile drawer opens with Diagnostic secondary action', await mp.locator('.drawer.open').isVisible() && (await mp.locator('.drawer').innerText()).includes('Diagnostic / Upload materials'));
  ok('console errors none', errors.length === 0);
  if (errors.length) console.log(errors);
  console.log(`CHECKS ${checks} passed`);
  await browser.close();
} finally { server.kill(); }
