import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
const port = 3207;
const server = spawn('node', ['scripts/serve-static.mjs', String(port)], { cwd: process.cwd(), stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
const ok = (name, cond, extra = '') => { console.log(cond ? 'PASS' : 'FAIL', name, extra); if (!cond) process.exitCode = 1; else checks++; };
const shotDir = '/home/hatch/workspace/your_files/studypulse-devpost';
await mkdir(shotDir, { recursive: true });
try {
  for (let i = 0; i < 40; i++) { try { const r = await fetch(`http://localhost:${port}`); if (r.ok) break; } catch {} await wait(400); }
  const browser = await chromium.launch({ executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 412, height: 850 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  const overflow = async () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const body = async () => page.locator('body').innerText();

  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload({ waitUntil: 'networkidle' }); await wait(800);
  ok('landing mobile no nav/CTA/overflow, labels linked', await page.locator('.bottom-nav').count() === 0 && await page.locator('.floating-cta').count() === 0 && await overflow() <= 0 && await page.locator('label[for="signin-name"]').count() === 1 && await page.locator('label[for="signin-email"]').count() === 1);
  const dotBox = await page.locator('.slide-dots button').first().boundingBox();
  ok('slideshow dot tap target at least 28px', dotBox.width >= 28 && dotBox.height >= 28, JSON.stringify(dotBox));
  await page.screenshot({ path: `${shotDir}/01-landing-mobile.png` });
  await page.getByLabel('Your name').fill('Audit Student');
  await page.getByLabel('Email (optional)').fill('audit@example.edu');
  await page.getByRole('button', { name: 'Continue with local profile' }).click(); await wait(700);
  ok('sign-in lands Today and stays', new URL(page.url()).pathname === '/today.html' && (await body()).includes('Add your materials'));
  // Guest-empty equivalent: all sections accessible before diagnostic.
  for (const [label, file] of [['Circle','circle'],['Session','session'],['Board','board'],['Progress','progress'],['Today','today']]) {
    await page.locator('.bottom-nav a', { hasText: label }).click(); await wait(650);
    ok(`empty setup click ${label} loads /${file}.html and stays`, new URL(page.url()).pathname === `/${file}.html` && await page.title() === `${label} | StudyPulse` && await overflow() <= 0);
  }
  // Drawer focus/inert and diagnostic.
  await page.getByRole('button', { name: 'Open navigation menu' }).click(); await wait(450);
  ok('drawer opens, focus inside, diagnostic secondary', await page.locator('.drawer.open').isVisible() && await page.evaluate(() => document.querySelector('.drawer').contains(document.activeElement)));
  await page.keyboard.press('Escape'); await wait(350);
  ok('drawer Esc closes and focus returns to menu', await page.locator('.drawer.open').count() === 0 && await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Open navigation menu'));
  await page.getByRole('button', { name: 'Open navigation menu' }).click(); await wait(400);
  await page.locator('.drawer-diagnostic').click(); await wait(700);
  const stepOrder = await page.locator('.diagnostic-step .step-label').allInnerTexts();
  ok('diagnostic steps in DOM order 1-2-3-4', stepOrder.map(x=>x.toLowerCase()).join('|') === 'step 1 of 4|step 2 of 4|step 3 of 4|step 4 of 4', stepOrder.join('|'));
  await page.getByLabel('Course', { exact: true }).fill('MTH 101');
  await page.getByLabel('Topic focus').selectOption('Integration by Parts');
  await page.getByLabel('Notes or past questions').fill('Past question: integrate x sin x. Common mistake: choosing u badly.');
  await page.getByRole('button', { name: 'x', exact: true }).click();
  ok('diagnostic answer aria-pressed', await page.getByRole('button', { name: 'x', exact: true }).getAttribute('aria-pressed') === 'true');
  await page.getByRole('button', { name: 'Save diagnostic', exact: true }).click(); await wait(500);
  ok('diagnostic save confirmation and plan', /Saved at/.test(await body()) && /Your plan is built/.test(await body()));
  await page.screenshot({ path: `${shotDir}/02-diagnostic-mobile.png` });
  await page.getByRole('button', { name: 'Create my circle' }).click(); await wait(900);
  ok('create circle loads circle.html with code', new URL(page.url()).pathname === '/circle.html' && /Copy invite|Waiting for peers/.test(await body()));
  await page.getByRole('button', { name: /Copy invite|Invite copied/ }).click(); await wait(350);
  ok('copy invite gives visible feedback', /Invite copied|Copy did not work/.test(await body()));
  await page.screenshot({ path: `${shotDir}/03-circle-mobile.png` });
  // Invalid join error state via fresh guest context state manipulation through UI after sign out would lose data; test validation message by direct local state profile no circle.
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('studypulse-v2')); s.joined = false; s.circleCode = ''; localStorage.setItem('studypulse-v2', JSON.stringify(s)); });
  await page.reload({ waitUntil: 'networkidle' }); await wait(700);
  await page.getByLabel('Join with room code').fill('ABC');
  await page.getByRole('button', { name: 'Join circle' }).click(); await wait(350);
  ok('invalid room code stays with clear error', new URL(page.url()).pathname === '/circle.html' && (await body()).includes('Room codes are 6 characters'));
  await page.getByLabel('Join with room code').fill('K7QX2M');
  await page.getByRole('button', { name: 'Join circle' }).click(); await wait(800);
  ok('valid room code joins and stays circle.html', new URL(page.url()).pathname === '/circle.html' && (await body()).includes('K7QX2M'));
  // Board add/search/filter/mistakes/marks.
  await page.locator('.bottom-nav a', { hasText: 'Board' }).click(); await wait(650);
  await page.getByLabel('Add resource').selectOption('pitfall');
  await page.getByLabel('Resource title').fill('Choosing u badly loses simplification');
  await page.locator('.board-inline-btn', { hasText: 'Add to board' }).click(); await wait(450);
  await page.getByLabel('Add resource').selectOption('past-question');
  await page.getByLabel('Resource title').fill('2024 integration question');
  await page.locator('.board-inline-btn', { hasText: 'Add to board' }).click(); await wait(450);
  ok('board in-page add works with confirmation', (await body()).includes('Added to the board.') && await page.locator('.resource-card').count() === 2);
  await page.getByLabel('Search the board').fill('choosing');
  await wait(250);
  ok('board search narrows to common mistake', await page.locator('.resource-card').count() === 1 && (await body()).includes('1 of 2 shown'));
  await page.getByRole('button', { name: 'Clear search and filter' }).click();
  await page.getByRole('button', { name: /Common mistakes/ }).click(); await wait(250);
  ok('board common mistakes filter', await page.locator('.resource-card').count() === 1 && (await body()).includes('Common mistakes are the pitfalls'));
  await page.getByRole('button', { name: 'Helpful', exact: true }).first().click();
  await page.getByRole('button', { name: 'Mark resolved' }).first().click(); await wait(250);
  ok('board helpful/resolved marks persist in UI', (await body()).includes('Helpful ✓') && (await body()).includes('Resolved ✓'));
  await page.getByLabel('Search the board').fill('zzzz-no-match'); await wait(250);
  ok('board no-results empty state', (await body()).includes('No matches') && await page.getByRole('button', { name: 'Show everything' }).isVisible());
  await page.getByRole('button', { name: 'Show everything' }).click(); await wait(250);
  await page.screenshot({ path: `${shotDir}/04-board-mobile.png` });
  // Session finish and progress.
  await page.locator('.bottom-nav a', { hasText: 'Session' }).click(); await wait(650);
  ok('session planned timer and labels', /\d{2}:00/.test(await body()) && await page.locator('label[for="session-fuzzy"]').count() === 1);
  await page.getByRole('button', { name: 'Open navigation menu' }).click(); await wait(400);
  await page.locator('.drawer-actions button', { hasText: 'Short session (60s)' }).click(); await wait(1300);
  ok('short session starts on session.html', new URL(page.url()).pathname === '/session.html' && /00:5\d/.test(await body()));
  const firstOption = page.locator('.practice-card .opt').first();
  await firstOption.click(); await wait(300);
  ok('practice feedback is status region', await page.locator('.practice-card [role="status"]').count() >= 1);
  await page.getByLabel('What still feels fuzzy?').fill('Choosing u');
  await page.locator('.floating-cta').click(); await wait(700);
  ok('finish session loads progress with actual record', new URL(page.url()).pathname === '/progress.html' && /1 session/.test(await body()) && (await body()).includes('Choosing u'));
  await page.screenshot({ path: `${shotDir}/05-progress-mobile.png` });
  await page.goBack(); await wait(650); await page.locator('.completion-card').scrollIntoViewIfNeeded().catch(()=>{}); await wait(450);
  ok('browser back returns session.html completion summary', new URL(page.url()).pathname === '/session.html' && /last session complete/i.test(await body()), page.url()+' '+await page.evaluate(()=>document.querySelector('.completion-card')?.outerHTML?.slice(0,500)||'NO CARD '+document.body.innerHTML.slice(-500)));
  await page.screenshot({ path: `${shotDir}/06-session-mobile.png` });
  await page.locator('.bottom-nav a', { hasText: 'Today' }).click(); await wait(650);
  await page.screenshot({ path: `${shotDir}/07-today-mobile.png` });
  // Desktop 1440 all pages centered/no overflow/nav CTA geometry.
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const route of ['today','circle','session','board','progress','diagnostic']) {
    await page.goto(`http://localhost:${port}/${route}.html`, { waitUntil: 'networkidle' }); await wait(650);
    const geo = await page.evaluate(() => {
      const main = document.querySelector('main,.wrap'); const r = main?.getBoundingClientRect();
      const nav = document.querySelector('.bottom-nav')?.getBoundingClientRect();
      const cta = document.querySelector('.floating-cta')?.getBoundingClientRect();
      return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, left: r?.left, right: innerWidth - (r?.right || 0), navTop: nav?.top, ctaBottom: cta?.bottom };
    });
    ok(`desktop ${route}.html centered/no overflow/CTA above nav`, geo.overflow <= 0 && Math.abs(geo.left - geo.right) < 3 && geo.ctaBottom < geo.navTop, JSON.stringify(geo));
  }
  await page.goto(`http://localhost:${port}/today.html`, { waitUntil: 'networkidle' }); await wait(700);
  await page.screenshot({ path: `${shotDir}/08-today-desktop.png` });
  // Demo labelled, default no demo peers after reset.
  await page.goto(`http://localhost:${port}/today.html?demo=true`, { waitUntil: 'networkidle' }); await wait(700);
  ok('demo explicit and labelled', (await body()).includes('Demo mode') && /demo/.test(await body()), (await body()).slice(0,300));
  await page.goto(`http://localhost:${port}/index.html`, { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload({ waitUntil: 'networkidle' }); await wait(700);
  ok('default landing has no demo peers/fake progress', !/\bAda\b|\bTunde\b|\bZainab\b/.test(await body()));
  ok('no em dash in visible landing copy', !(await body()).includes('—'));
  ok('console/page/network errors none', errors.length === 0, errors.join(' | '));
  console.log(`CHECKS ${checks} passed`);
  await browser.close();
} finally { server.kill(); }
