import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

const out = '/home/hatch/workspace/your_files/studypulse-stuck-input';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], { env: { ...process.env, PORT: '3254' }, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch({ executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome', args: ['--no-sandbox'] });
const checks = [];
const check = (name, ok) => { checks.push(name); if (!ok) throw new Error(`FAIL: ${name}`); console.log('ok', name); };
const MATERIAL = 'CHM101 Atomic Theory. Isotopes have the same atomic number and different mass numbers. Isobars have the same mass number and different atomic numbers. Atomic radius decreases across a period because nuclear charge increases and pulls electrons closer. Ionisation energy increases across a period and decreases down a group. Electron affinity is energy released when a gaseous atom gains an electron.';
const FOCUS = ['Isotopes', 'Isobars', 'Atomic radius', 'Ionisation energy', 'Electron affinity'];
const QUESTIONS = Array.from({ length: 10 }, (_, i) => ({
  q: `Question ${i + 1} from your CHM101 material?`,
  options: [`Correct ${i + 1}`, `Wrong A ${i + 1}`, `Wrong B ${i + 1}`, `Wrong C ${i + 1}`],
  answer: 0, why: `Your material supports correct ${i + 1}.`, focus: FOCUS[i % FOCUS.length],
}));
const payloads = [];
try {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/ai', async route => {
    const body = JSON.parse(route.request().postData() || '{}');
    payloads.push(body);
    let reply = { mode: 'local-fallback' };
    if (body.task === 'diagnostic') reply = { mode: 'gemini', questions: QUESTIONS };
    if (body.task === 'practice') reply = { mode: 'gemini', question: { q: 'Why does atomic radius fall across a period?', options: ['Nuclear charge rises', 'Electrons leave', 'Mass falls', 'Shells disappear'], answer: 0, why: 'Stronger nuclear pull draws electrons closer.' } };
    if (body.task === 'explain' && body.stuckQuestion?.includes('quantum tunnelling')) {
      reply = { mode: 'gemini', insufficient: true, reason: 'The saved material does not mention quantum tunnelling.' };
    } else if (body.task === 'explain' && body.stuckQuestion) {
      reply = { mode: 'gemini', text: 'Your material says nuclear charge increases across a period. The stronger pull draws electrons closer, so atomic radius decreases.', trap: 'Do not say a new shell is added across a period.' };
    } else if (body.task === 'explain') {
      reply = { mode: 'gemini', text: 'Weak starter: atomic radius falls across a period because nuclear charge rises.', trap: 'Saying radius grows across a period.' };
    }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(reply) });
  });
  await page.goto('http://localhost:3254/index.html');
  await page.evaluate((material) => {
    localStorage.clear();
    localStorage.setItem('studypulse-v2', JSON.stringify({
      profile: { name: 'Guest student', email: '', guest: true }, lastProfileName: 'Guest student', onboarded: false,
      course: 'CHM101', topic: 'Atomic Theory', customTopic: '', style: 'step-by-step',
      confidence: 3, energy: 3, sleep: 7, stress: 2, timeAvailable: 30, calendar: '',
      materialText: material, materialName: 'chm101.pdf', materialSource: 'upload', aiConsent: true,
      diagAnswers: {}, sessionsList: [{
        id: 'sess-old', at: Date.now() - 86400000, topic: 'Atomic Theory', course: 'CHM101',
        minutes: 10, correct: 2, answered: 3, score: 67, fuzzy: 'why radius falls across a period', reflection: 'Nuclear charge matters.',
      }], resources: [], boardMarks: {}, pendingBoardMarks: [],
    }));
  }, MATERIAL);

  await page.goto('http://localhost:3254/diagnostic.html');
  await page.getByRole('button', { name: 'Make 10 questions from my material' }).waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Make 10 questions from my material' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.diag-question').length === 10);
  for (let i = 0; i < 10; i++) await page.locator('.diag-question').nth(i).locator('.diag-option').nth(i < 7 ? 0 : 1).click();
  await page.getByRole('button', { name: 'Submit answers' }).click();
  await page.waitForFunction(() => document.body.textContent.includes('Weak parts:'));
  await page.getByRole('button', { name: 'Save diagnostic' }).click();
  await page.waitForFunction(() => document.querySelector('.floating-cta')?.textContent.includes('Start'));
  check('exact guest diagnostic saved', await page.evaluate(() => JSON.parse(localStorage.getItem('studypulse-v2')).onboarded === true));

  await page.goto('http://localhost:3254/today.html');
  await page.waitForTimeout(1100);
  await page.locator('.today-start-button').click();
  await page.waitForURL('**/session.html');
  await page.waitForFunction(() => document.body.textContent.includes('Read your material now'), null, { timeout: 10000 });
  await page.waitForFunction(() => document.body.textContent.includes('Weak starter: atomic radius falls'), null, { timeout: 10000 });
  const session = await page.locator('body').innerText();
  check('Session says read own material', session.includes('Open your book, notes or PDF and read for this session.'));
  check('stuck input is labelled clearly', session.includes('Stuck? Type or paste the exact part'));
  check('auto weak starter is secondary', session.toLowerCase().includes('weak parts starter') && session.indexOf('Explain this') < session.toLowerCase().indexOf('weak parts starter'));

  const stuckText = 'Why does atomic radius decrease across a period if protons are added?';
  await page.getByLabel('Stuck? Type or paste the exact part').fill(stuckText);
  await page.getByRole('button', { name: 'Explain this' }).click();
  await page.waitForFunction(() => document.body.textContent.includes('The stronger pull draws electrons closer'), null, { timeout: 10000 });
  const stuckPayload = payloads.find(p => p.task === 'explain' && p.stuckQuestion === stuckText);
  check('stuck payload carries exact part', Boolean(stuckPayload));
  check('stuck payload carries saved material and focus', stuckPayload.material.includes('Atomic radius decreases') && stuckPayload.weakTopics.includes('Atomic radius') && stuckPayload.fuzzyPoint === 'why radius falls across a period');
  check('answer labels saved material source', (await page.locator('.stuck-answer').innerText()).includes('AI explanation from your saved material'));
  await page.locator('.stuck-box').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/session-stuck-mobile.png` });

  await page.reload();
  await page.waitForTimeout(1200);
  check('stuck input persists after reload', await page.getByLabel('Stuck? Type or paste the exact part').inputValue() === stuckText);
  check('stuck answer persists after reload', (await page.locator('body').innerText()).includes('The stronger pull draws electrons closer'));

  await page.getByLabel('Stuck? Type or paste the exact part').fill('What is quantum tunnelling in this topic?');
  await page.getByRole('button', { name: 'Explain this' }).click();
  await page.waitForFunction(() => document.body.textContent.includes('does not cover this yet'), null, { timeout: 10000 });
  check('insufficient material is honest', (await page.locator('body').innerText()).includes('Add that part to your material in Diagnostic'));

  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('studypulse-v2'));
    s.aiConsent = false;
    localStorage.setItem('studypulse-v2', JSON.stringify(s));
  });
  await page.reload();
  await page.waitForTimeout(1200);
  check('no consent state is clear', (await page.locator('body').innerText()).includes('AI consent is off. Turn it on in Diagnostic to use Explain this.'));

  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('studypulse-v2'));
    s.aiConsent = true; s.materialText = '';
    localStorage.setItem('studypulse-v2', JSON.stringify(s));
  });
  await page.reload();
  await page.waitForTimeout(1200);
  check('no material state is clear', (await page.locator('body').innerText()).includes('No saved material yet. Add your material in Diagnostic first'));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('no horizontal overflow mobile', overflow <= 0);
  await page.locator('.explain-card').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/session-read-mobile.png` });
  check('no page errors', errors.length === 0);
  console.log(`Stuck input drive ${checks.length}/${checks.length} pass`);
} finally {
  await browser.close();
  srv.kill();
}
