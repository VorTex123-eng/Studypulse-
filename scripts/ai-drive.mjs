import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

const out = '/home/hatch/workspace/your_files/studypulse-ai';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], {
  env: { ...process.env, PORT: '3227' }, stdio: 'ignore',
});
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',
  args: ['--no-sandbox'],
});
const checks = [];
const check = (name, ok) => { checks.push(name); if (!ok) throw new Error(name); };

const MATERIAL = 'Integration by parts notes. Choose u so it simplifies when differentiated. '
  + 'For x times e to the x, u equals x, dv equals e to the x dx, answer x e to the x minus e to the x plus C. '
  + 'Trap: choosing u as the exponential never simplifies. LIATE order: logarithmic, inverse, algebraic, trigonometric, exponential.';

const AI_REPLIES = {
  diagnostic: {
    mode: 'gemini', model: 'mock', questions: [
      { q: 'From your notes, for x times e to the x, what is u?', options: ['e to the x', 'x', 'the whole product', '1'], answer: 1, why: 'u simplifies when differentiated.' },
      { q: 'What does LIATE put first?', options: ['Algebraic', 'Exponential', 'Logarithmic', 'Trigonometric'], answer: 2, why: 'Logarithmic comes first.' },
      { q: 'What is the trap in your notes?', options: ['Forgetting C', 'Choosing u as the exponential', 'Using radians', 'Skipping dv'], answer: 1, why: 'It never simplifies.' },
    ],
  },
  explain: { mode: 'gemini', model: 'mock', text: 'From your notes: pick u as the part that simplifies when differentiated. For x times e to the x, u is x, so the new integral is smaller than the first.', trap: 'Choosing u as the exponential never simplifies.' },
  practice: { mode: 'gemini', model: 'mock', question: { q: 'Using LIATE from your notes, in x sin x which part is u?', options: ['sin x', 'x', 'both', 'neither'], answer: 1, why: 'Algebraic before trigonometric.' } },
  reflection: { mode: 'gemini', model: 'mock', analysis: 'LIATE choice is solid now. Sign handling is the part to fix next.', nextFocus: 'Signs when v is negative', encouragement: 'Finished. Signs next session.' },
  pitfalls: { mode: 'gemini', model: 'mock', pitfalls: ['Choosing u as the exponential', 'Losing the negative sign in v'] },
};

try {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const aiCalls = [];
  await page.route('**/api/ai', async route => {
    const body = JSON.parse(route.request().postData() || '{}');
    aiCalls.push(body);
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(AI_REPLIES[body.task] || { mode: 'local-fallback' }) });
  });
  await page.goto('http://localhost:3227/index.html');
  await page.evaluate((material) => {
    localStorage.setItem('studypulse-v2', JSON.stringify({
      profile: { name: 'Eghosa', email: '', guest: true }, onboarded: true,
      course: 'MTH 101', topic: 'Integration by Parts', customTopic: '', style: 'worked-example',
      confidence: 3, energy: 3, sleep: 7, stress: 3, timeAvailable: 25,
      materialText: material, materialName: 'notes.txt', materialSource: 'paste',
      aiConsent: true, diagAnswers: {},
      plan: { minutes: 25, intensity: 'standard', difficultyStart: 1, gapFocus: 'consolidation', why: ['Practise first.'] },
      resources: [
        { id: 'r-a', kind: 'pitfall', title: 'Choosing u as the exponential', topic: 'Integration by Parts', by: 'Ada' },
        { id: 'r-b', kind: 'pitfall', title: 'Losing the negative sign', topic: 'Integration by Parts', by: 'Tunde' },
      ],
      reflection: 'LIATE finally clicked', fuzzy: 'signs when v is negative',
      sessionsList: [],
    }));
    localStorage.setItem('studypulse-session-runtime', JSON.stringify({
      demo: false, timer: { endsAt: Date.now() + 20 * 60 * 1000, total: 1500, pausedLeft: null },
      sessionActive: true, explain: '', explainMode: '', questionMode: '',
      question: { d: 1, q: 'Local starter?', options: ['a', 'b', 'c', 'd'], answer: 0, why: '' },
      picked: null, difficulty: 1, answered: [], correctCount: 0,
    }));
  }, MATERIAL);

  // Diagnostic: consent visible, generate questions from material
  await page.goto('http://localhost:3227/diagnostic.html');
  await page.waitForTimeout(900);
  check('consent checkbox checked and explained', await page.evaluate(() => {
    const box = document.querySelector('.ai-consent input');
    return box?.checked && document.body.textContent.includes('Use AI with my material');
  }));
  await page.getByRole('button', { name: 'Make questions from my material' }).click();
  await page.waitForFunction(() => document.body.textContent.includes('AI questions from your material'));
  check('diagnostic AI questions rendered', await page.evaluate(() =>
    document.body.textContent.includes('From your notes, for x times e to the x')));
  check('diagnostic call carried consent and material', aiCalls.some(c => c.task === 'diagnostic' && c.consent === true && c.material.includes('LIATE')));
  await page.evaluate(() => document.querySelector('.diagnostic-step-three')?.scrollIntoView());
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/diagnostic-ai-mobile.png` });

  // Session: AI explain + practice + reflection
  await page.goto('http://localhost:3227/session.html');
  await page.waitForFunction(() => document.body.textContent.includes('AI explanation from your material'), null, { timeout: 10000 });
  await page.waitForFunction(() => document.body.textContent.includes('AI practice from your material'), null, { timeout: 10000 });
  check('session AI explain and practice labelled', true);
  await page.getByRole('button', { name: 'Analyse my reflection' }).click();
  await page.waitForFunction(() => document.body.textContent.includes('AI reflection'));
  check('reflection analysis rendered', await page.evaluate(() =>
    document.body.textContent.includes('Signs when v is negative')));
  await page.evaluate(() => document.querySelector('.explain-card')?.scrollIntoView());
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/session-ai-mobile.png` });

  // Board: pitfalls summary
  await page.goto('http://localhost:3227/board.html');
  await page.waitForTimeout(900);
  await page.getByRole('button', { name: 'Summarise common mistakes' }).click();
  await page.waitForFunction(() => document.body.textContent.includes('AI summary from your board'));
  check('pitfalls summary rendered', await page.evaluate(() =>
    document.body.textContent.includes('Losing the negative sign in v')));
  await page.evaluate(() => document.querySelector('.pitfalls-card')?.scrollIntoView());
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/board-ai-mobile.png` });

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('no horizontal overflow', overflow <= 0);
  check('no page errors', errors.length === 0);
  console.log(`AI drive ${checks.length}/${checks.length} pass: ${checks.join('; ')}`);
} finally {
  await browser.close();
  srv.kill();
}
