import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

const out = '/home/hatch/workspace/your_files/studypulse-material';
await mkdir(out, { recursive: true });
const srv = spawn('node', ['scripts/serve-static.mjs'], { env: { ...process.env, PORT: '3237' }, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome',
  args: ['--no-sandbox'],
});
const checks = [];
const check = (name, ok) => { checks.push(name); if (!ok) throw new Error(name); console.log('ok', name); };

try {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => console.log('console', m.type(), m.text())); page.on('requestfailed', r => console.log('reqfail', r.url(), r.failure()?.errorText));
  await page.goto('http://localhost:3237/index.html');
  await page.evaluate(() => {
    localStorage.setItem('studypulse-v2', JSON.stringify({
      profile: { name: 'Eghosa', email: '', guest: true }, onboarded: true,
      course: '', topic: '', customTopic: '', style: 'worked-example',
      confidence: 3, energy: 3, sleep: 7, stress: 3, timeAvailable: 25,
      materialText: '', materialName: '', materialSource: '', aiConsent: false,
      diagAnswers: {}, sessionsList: [], resources: [],
    }));
  });
  await page.goto('http://localhost:3237/diagnostic.html', { waitUntil: 'domcontentloaded' }).catch(() => {}); await page.waitForTimeout(1200);
  await page.waitForFunction(() => document.body.textContent.includes('Upload PDF / DOCX / TXT'));
  check('upload button names PDF DOCX TXT', true);
  check('consent checkbox present unchecked', await page.locator('.ai-consent input').isChecked() === false);
  let body = await page.locator('body').innerText();
  check('step3 empty no preset questions', body.includes('No questions yet') && !body.includes('best choice for u') && !body.includes('log₂(32)') && !body.includes('√50'));
  check('topic free text no preset dropdown', await page.locator('#diagnostic-topic').evaluate(e => e.tagName) === 'INPUT' && !(await page.locator('body').innerText()).includes('Choose a topic'));
  await page.locator('.diagnostic-step-three').scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await page.screenshot({ path: `${out}/diagnostic-step3-empty-mobile.png` });
  await page.locator('.diagnostic-step-one').scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await page.screenshot({ path: `${out}/diagnostic-step1-freetext-mobile.png` });
  await page.getByPlaceholder('Type your course').fill('BIO 102');
  await page.getByPlaceholder('Type your topic').fill('Photosynthesis');
  check('typed course topic accepted', await page.getByPlaceholder('Type your topic').inputValue() === 'Photosynthesis');

  const input = page.locator('input[type=file]');
  // PDF via real pdf.js CDN
  await input.setInputFiles('/tmp/sp-material/notes.pdf');
  try { await page.waitForFunction(() => document.body.textContent.includes('words extracted'), null, { timeout: 30000 }); } catch(e) { console.log('BODY', await page.locator('body').innerText()); console.log('TA', await page.locator('#material-text').inputValue()); throw e; }
  body = await page.locator('body').innerText();
  check('pdf compact summary no duplicate preview', body.includes('notes.pdf') && /words ready/.test(body) && !body.includes('characters') && await page.locator('.material-preview').count() === 0);
  await page.getByRole('button', { name: 'View or edit text' }).click();
  let ta = await page.locator('#material-text').inputValue();
  check('pdf readable text not garbage', ta.includes('Integration by parts is a method') && ta.includes('LIATE') && !/�/.test(ta));
  await page.locator('.material-card').scrollIntoViewIfNeeded(); await page.waitForTimeout(500); await page.screenshot({ path: `${out}/diagnostic-pdf-mobile.png` });

  // Scanned/blank PDF rejected, previous material kept
  await input.setInputFiles('/tmp/sp-material/scanned.pdf');
  await page.waitForFunction(() => document.body.textContent.includes('scanned or image-only'), null, { timeout: 30000 });
  ta = await page.locator('#material-text').inputValue();
  check('scanned pdf honest error keeps previous', ta.includes('LIATE'));

  // DOCX replace via Mammoth CDN
  await input.setInputFiles('/tmp/sp-material/notes.docx');
  await page.waitForFunction(() => document.body.textContent.includes('Saved notes.docx'), null, { timeout: 30000 });
  ta = await page.locator('#material-text').inputValue();
  check('docx readable replace', ta.includes('Choose u so it simplifies'));

  // TXT replace
  await input.setInputFiles('/tmp/sp-material/notes.txt');
  await page.waitForFunction(() => document.body.textContent.includes('Saved notes.txt'), null, { timeout: 30000 });
  check('txt readable replace', (await page.locator('#material-text').inputValue()).includes('common trap'));

  // Remove, then paste
  await page.getByRole('button', { name: 'Remove material' }).click();
  await page.waitForFunction(() => document.body.textContent.includes('Material removed'));
  check('remove clears', (await page.locator('#material-text').inputValue()) === '');
  await page.locator('#material-text').fill('Pasted notes about waves. Wave speed equals frequency times wavelength. '.repeat(3));
  body = await page.locator('body').innerText();
  check('paste words ready once', /words ready/.test(body) && await page.locator('.material-preview').count() === 0);
  await page.locator('.ai-consent input').check();
  check('consent can turn on', await page.locator('.ai-consent input').isChecked());
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('mobile no overflow', overflow <= 0);
  check('no page errors', errors.length === 0);
  await page.screenshot({ path: `${out}/diagnostic-material-mobile.png`, fullPage: false });
  await page.evaluate(() => localStorage.clear());
  await page.goto('http://localhost:3237/index.html?demo=true');
  await page.waitForTimeout(1200);
  body = await page.locator('body').innerText();
  check('demo param creates no demo content', !body.includes('Demo mode') && !/\bAda\b|\bTunde\b|\bZainab\b/.test(body));
  console.log(`material upload drive ${checks.length}/${checks.length} pass`);
} finally {
  await browser.close();
  srv.kill();
}
