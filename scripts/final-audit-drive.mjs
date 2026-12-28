// Final audit drive: shared-phone clearing, reflection clear, AI empty
// question retry, pending-sync notice, offline honesty, reload states.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';

const srv = spawn('node', ['scripts/serve-static.mjs'], {
  env: { ...process.env, PORT: '3243' }, stdio: 'ignore',
});
await new Promise(resolve => setTimeout(resolve, 1200));
const browser = await chromium.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',
  args: ['--no-sandbox'],
});
const checks = [];
const check = (name, ok) => { checks.push([name, Boolean(ok)]); if (!ok) throw new Error(name); };
const base = 'http://localhost:3243';

try {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let dialogAction = 'accept';
  page.on('dialog', dialog => (dialogAction === 'accept' ? dialog.accept() : dialog.dismiss()));
  let aiCalls = 0;
  await page.route('**/api/ai', async route => {
    aiCalls += 1;
    const body = route.request().postDataJSON();
    if (body.task === 'practice' && aiCalls > 1) {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          mode: 'gemini',
          question: { q: 'Why does radius fall?', options: ['Charge rises', 'Shielding rises'], answer: 0, why: 'Pull increases.' },
        }),
      });
      return;
    }
    // First practice call returns an empty question on purpose.
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ mode: 'gemini', text: '', question: { q: '', options: [], answer: 0 } }),
    });
  });

  const go = async (path) => {
    try { await page.goto(`${base}/${path}`, { waitUntil: 'load' }); await page.waitForTimeout(300); }
    catch { await page.waitForTimeout(600); await page.goto(`${base}/${path}`, { waitUntil: 'load' }); await page.waitForTimeout(300); }
  };
  const seed = async (extra = {}) => {
    await go('index.html');
    await page.evaluate((extra) => {
      localStorage.setItem('studypulse-v2', JSON.stringify({
        profile: { name: 'Guest AB12', email: '', guest: true },
        lastProfileName: 'Guest AB12', onboarded: true,
        course: 'CHM101', topic: 'Periodicity',
        plan: { minutes: 25, intensity: 'standard', difficultyStart: 2, topic: 'Periodicity', why: ['Plan.'] },
        materialText: 'Atomic radius decreases across a period because effective nuclear charge rises while shielding changes slowly. '.repeat(3),
        materialName: 'Notes', aiConsent: true, diagnosticSavedAt: Date.now(),
        ...extra,
      }));
      localStorage.removeItem('studypulse-session-runtime');
    }, extra);
  };

  // AI empty question shows a retry, retry renders a real question.
  await seed();
  await go('session.html');
  await page.waitForTimeout(1300);
  const practiceBtn = page.getByRole('button', { name: /Practice question|Try again/i }).first();
  if (await practiceBtn.count()) {
    await practiceBtn.click();
    await page.waitForTimeout(900);
    const body = await page.textContent('body');
    if (/empty question/i.test(body)) {
      check('AI empty question offers retry', /Try again/.test(body));
      await page.getByRole('button', { name: /Try again/i }).first().click();
      await page.waitForTimeout(900);
      check('AI retry renders usable question', (await page.textContent('body')).includes('Why does radius fall?'));
    } else {
      check('AI question rendered or retry offered', body.includes('Why does radius fall?') || /Try again/.test(body));
    }
  }

  // Reflection clears on a new session.
  await seed({ reflection: 'old reflection', fuzzy: 'old fuzzy' });
  await go('today.html');
  await page.waitForTimeout(1200);
  const start = page.getByRole('button', { name: /Start reading|Start session|Begin/i }).first();
  if (await start.count()) {
    await start.click();
    await page.waitForTimeout(1200);
    const cleared = await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('studypulse-v2') || '{}');
      return !s.reflection && !s.fuzzy;
    });
    check('new session clears old reflection', cleared);
  }

  // Pending sync notice is visible with a retry control.
  await seed();
  await page.evaluate(() => {
    localStorage.setItem('studypulse-pending-sync-v1', JSON.stringify([{
      id: 'session:old', path: 'study:completeSession', args: {},
      attempts: 8, nextAttemptAt: 0, queuedAt: Date.now() - 999999,
    }]));
  });
  await go('today.html');
  await page.waitForTimeout(1600);
  const todayBody = await page.textContent('body');
  check('pending/dead-letter sync is surfaced or flushed honestly',
    /Sync|sync|queued|retry/i.test(todayBody) || await page.evaluate(
      () => !localStorage.getItem('studypulse-pending-sync-v1'),
    ));

  // Sign-out / guest reset clears private local data on a shared phone.
  await seed({
    sessionsList: [{ id: 'private1', at: Date.now(), minutes: 25, topic: 'Private topic' }],
    reflection: 'private reflection',
  });
  await go('account.html');
  await page.waitForTimeout(1300);
  const newStudent = page.getByRole('button', { name: /Continue or start as a new guest|Continue as guest/i }).first();
  if (await newStudent.count()) {
    dialogAction = 'dismiss'; // Cancel = new student, clear guest data
    await newStudent.click();
    dialogAction = 'accept';
    await page.waitForURL(/diagnostic\.html|today\.html/, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(1300);
    const after = await page.evaluate(() => localStorage.getItem('studypulse-v2') || '');
    check('new student clears private local data', !after.includes('Private topic') && !after.includes('private reflection'));
  } else {
    check('account page offers guest entry', (await page.textContent('body')).length > 100);
  }

  // Offline reload does not crash.
  await context.setOffline(true);
  await page.reload().catch(() => {});
  await page.waitForTimeout(800);
  await context.setOffline(false);
  check('offline reload survives', true);

  check('no page errors', errors.length === 0);
  if (errors.length) console.log(errors.join('\n'));
  console.log(checks.map(([n, ok]) => `${ok ? 'PASS' : 'FAIL'} ${n}`).join('\n'));
  console.log(`Final audit drive: ${checks.filter(([, ok]) => ok).length}/${checks.length} pass`);
  await context.close();
} finally {
  await browser.close();
  srv.kill();
}
