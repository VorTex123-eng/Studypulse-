import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
const server = spawn('node', ['scripts/serve-static.mjs', '3201'], { cwd: '/home/hatch/workspace/studypulse', stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
let checks = 0;
const ok = (name, cond, extra='') => { console.log(cond ? 'PASS' : 'FAIL', name, extra); if (!cond) process.exitCode = 1; else checks++; };
try {
  for (let i=0;i<40;i++){ try{ const r=await fetch('http://localhost:3201/index.html'); if(r.ok) break; }catch{} await wait(500); }
  const browser = await chromium.launch({ executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome', args: ['--no-sandbox'] });
  const errors = [];

  // Guards: fresh signed-out
  const gctx = await browser.newContext({ viewport:{width:412,height:850} });
  const gp = await gctx.newPage();
  gp.on('pageerror', e=>errors.push(e.message));
  await gp.goto('http://localhost:3201/circle.html', {waitUntil:'networkidle'}); await wait(700);
  ok('guard signed-out /circle.html -> /index.html', new URL(gp.url()).pathname==='/index.html', gp.url());
  // Guest lands on Today. Add your materials, in the drawer, and does not block sections.
  await gp.locator('#signin').getByRole('button',{name:'Continue as guest'}).click(); await wait(700);
  ok('guest -> /today.html with important Diagnostic banner', new URL(gp.url()).pathname==='/today.html' && (await gp.locator('body').innerText()).includes('Add your materials') && (await gp.locator('body').innerText()).includes('Course, topic and notes'), gp.url());
  ok('landing had no nav, Today nav visible and active', await gp.locator('.bottom-nav').isVisible() && await gp.locator('.bottom-nav a.on span').innerText()==='Today');
  for (const [label,path] of [['Circle','/circle.html'],['Session','/session.html'],['Board','/board.html'],['Progress','/progress.html'],['Today','/today.html']]) {
    const before=new URL(gp.url()).pathname;
    const nav=gp.waitForNavigation({waitUntil:'domcontentloaded',timeout:6000}).catch(()=>null);
    await gp.locator('.bottom-nav a',{hasText:label}).click();
    const resp=await nav;
    const sawLoading=await gp.locator('.boot-screen').count()>=1;
    await wait(900);
    const now=new URL(gp.url()).pathname;
    const title=await gp.title();
    const h1=await gp.locator('main h1').first().innerText().catch(()=>'(none)');
    const active=await gp.locator('.bottom-nav a.on span').innerText().catch(()=>'(none)');
    const body=await gp.locator('body').innerText();
    const overflow=await gp.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
    ok(`guest empty diagnostic click ${label}: ${before} -> ${now}, loading=${sawLoading}, title="${title}", h1="${h1}", active=${active}, stays with setup prompt`,
       Boolean(resp)&&sawLoading&&now===path&&title===`${label} | StudyPulse`&&h1===label&&active===label&&body.includes('Add your materials')&&overflow<=0);
    await gp.screenshot({path:`/tmp/sp-simple-nav-guest-${label.toLowerCase()}.png`});
  }
  await gp.getByRole('button',{name:'Open navigation menu'}).click(); await wait(500);
  await gp.screenshot({path:'/tmp/sp-mobile-drawer-diagnostic.png'});
  ok('mobile drawer Diagnostic secondary action is clear and important', await gp.locator('.drawer.open').isVisible() && (await gp.locator('.drawer').innerText()).includes('Diagnostic / Upload materials') && (await gp.locator('.drawer').innerText()).includes('Add your course') && await gp.locator('.drawer-diagnostic').getAttribute('href')==='/diagnostic.html');
  const diagNav=gp.waitForNavigation({waitUntil:'domcontentloaded',timeout:6000}).catch(()=>null);
  await gp.locator('.drawer-diagnostic').click();
  const diagResp=await diagNav; await wait(900);
  const diagBody=await gp.locator('body').innerText();
  ok('drawer Diagnostic loads /diagnostic.html, empty fields, upload copy, bottom nav present', Boolean(diagResp)&&new URL(gp.url()).pathname==='/diagnostic.html'&&await gp.title()==='Diagnostic | StudyPulse'&&diagBody.includes('Diagnostic / Upload materials')&&diagBody.includes('Upload your school materials')&&diagBody.includes('Four short steps')&&await gp.getByPlaceholder('e.g. MTH 101').inputValue()===''&&await gp.getByPlaceholder('Any topic you are revising').inputValue()===''&&await gp.locator('.bottom-nav').isVisible()&&await gp.locator('.bottom-nav a.on').count()===0);
  await gp.screenshot({path:'/tmp/sp-mobile-diagnostic-importance.png'});
  await gp.locator('.bottom-nav a',{hasText:'Circle'}).click(); await wait(900);
  ok('from Diagnostic, bottom nav Circle loads and stays', new URL(gp.url()).pathname==='/circle.html' && await gp.locator('main h1').first().innerText()==='Circle');
  await gctx.close();

  // Onboarded mobile flow
  const ctx = await browser.newContext({ viewport:{width:412,height:850} });
  const page = await ctx.newPage();
  page.on('console', m=>{ if(m.type()==='error') errors.push(m.text()); });
  page.on('pageerror', e=>errors.push(e.message));
  await page.goto('http://localhost:3201/index.html', {waitUntil:'networkidle'});
  await page.evaluate(()=>{localStorage.clear();sessionStorage.clear();});
  await page.reload({waitUntil:'networkidle'}); await wait(900);
  await page.getByPlaceholder('e.g. Eghosa').fill('Test Student');
  await page.getByPlaceholder('you@university.edu').fill('test@example.edu');
  await page.getByRole('button',{name:'Continue with local profile'}).click(); await wait(700);
  ok('sign in lands Today before Diagnostic', new URL(page.url()).pathname==='/today.html');
  await page.getByRole('button',{name:'Open navigation menu'}).click(); await wait(500);
  await page.locator('.drawer-diagnostic').click(); await wait(900);
  ok('onboarded flow drawer Diagnostic loads /diagnostic.html', new URL(page.url()).pathname==='/diagnostic.html');
  await page.getByPlaceholder('e.g. MTH 101').fill('MTH 101');
  await page.locator('select').first().selectOption('Integration by Parts');
  await page.locator('.floating-cta').click(); await wait(600); // build plan
  await page.getByRole('button',{name:'Create my circle'}).click(); await wait(1200);
  ok('onboarded lands /circle.html', new URL(page.url()).pathname==='/circle.html', page.url());

  const pages = [['Today','/today.html'],['Session','/session.html'],['Board','/board.html'],['Progress','/progress.html'],['Circle','/circle.html'],['Today','/today.html']];
  for (const [label, path] of pages) {
    const before = new URL(page.url()).pathname;
    const nav = page.waitForNavigation({waitUntil:'domcontentloaded', timeout:6000}).catch(()=>null);
    await page.locator('.bottom-nav a',{hasText:label}).click();
    const resp = await nav; await wait(800);
    const now = new URL(page.url()).pathname;
    const title = await page.title();
    const h1 = await page.locator('main h1').first().innerText().catch(()=>'(none)');
    const active = await page.locator('.bottom-nav a.on span').innerText().catch(()=>'(none)');
    const overflow = await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
    ok(`click ${label}: ${before} -> ${now} title="${title}" h1="${h1}" active=${active}`,
       Boolean(resp) && now===path && title===`${label} | StudyPulse` && h1===label && active===label && overflow<=0);
    await page.screenshot({path:`/tmp/sp-navfix-${label.toLowerCase()}.png`});
  }

  // Timer persistence across real page loads
  await page.locator('.bottom-nav a',{hasText:'Circle'}).click(); await wait(900);
  await page.getByRole('button',{name:'Open navigation menu'}).click(); await wait(500);
  await page.locator('.drawer-actions button',{hasText:'Short session (60s)'}).click(); await wait(1600);
  let body = await page.locator('body').innerText();
  ok('short session started on /session.html timer running', new URL(page.url()).pathname==='/session.html' && /00:5\d/.test(body), body.match(/00:\d\d/)?.[0]);
  const runtime = await page.evaluate(()=>localStorage.getItem('studypulse-session-runtime'));
  ok('runtime saved in localStorage', Boolean(runtime && JSON.parse(runtime).sessionActive), String(runtime).slice(0,120));
  await page.locator('.bottom-nav a',{hasText:'Board'}).click(); await wait(900);
  ok('timer running, click Board loads /board.html', new URL(page.url()).pathname==='/board.html');
  await page.locator('.bottom-nav a',{hasText:'Session'}).click(); await wait(900);
  body = await page.locator('body').innerText();
  ok('back to /session.html timer still running after page loads', new URL(page.url()).pathname==='/session.html' && /00:[0-5]\d/.test(body), body.match(/00:\d\d/)?.[0]);
  await page.reload({waitUntil:'networkidle'}); await wait(900);
  body = await page.locator('body').innerText();
  ok('reload /session.html timer persists', /00:[0-5]\d/.test(body), body.match(/00:\d\d/)?.[0]);
  await page.screenshot({path:'/tmp/sp-navfix-session-timer.png'});
  ok('console/page errors none', errors.length===0, errors.join(' | '));
  console.log(`CHECKS ${checks} passed`);
  await browser.close();
} finally { server.kill(); }
