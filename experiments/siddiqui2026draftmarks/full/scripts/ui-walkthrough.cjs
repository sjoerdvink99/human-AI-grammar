// Headless walkthrough of all five processes against a running server (npm run build && npm start).
// Needs Playwright available: NODE_PATH=/path/to/node_modules node scripts/ui-walkthrough.cjs
const { chromium } = require('playwright');
const BASE = process.env.BASE ?? 'http://localhost:3001/';
const OUT = process.env.SHOTS ?? 'shots';
require('fs').mkdirSync(OUT, { recursive: true });
const shot = async (p, n) => (await p.waitForTimeout(400), p.screenshot({ path: `${OUT}/${n}.png`, fullPage: true }));

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
  p.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()));
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await p.goto(BASE);
  await p.fill('.new-doc input', 'UI walkthrough');
  await p.click('text=New document');
  await p.waitForSelector('.editor');
  // process 1: human writes, specifies prompt, model_1 generates
  await p.click('.editor');
  await p.keyboard.type('Cities are changing. ');
  await p.fill('.ai-panel textarea', 'Continue with one sentence about bicycles in cities');
  await p.click('text=Ask assistant');
  await p.waitForSelector('.suggestion', { timeout: 120000 });
  await p.click('text=Regenerate');
  await p.waitForSelector('text=Regenerating…', { state: 'detached', timeout: 120000 });
  await p.click('.suggestion >> text=Insert');
  await p.waitForTimeout(300);
  // human modify: edit inside the AI text
  const ai = p.locator('.editor .ai-text').first();
  console.log('inserted AI text:', await ai.textContent());
  // place the caret after the AI text's first word, edit inside it, then split it with Enter
  await ai.evaluate((el) => {
    const r = document.createRange();
    const t = el.firstChild?.nodeType === 3 ? el.firstChild : el.querySelector('*').firstChild;
    const at = t.textContent.indexOf(' ') + 1;
    r.setStart(t, at); r.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  await p.waitForTimeout(100);
  await p.keyboard.type('really ');
  await p.keyboard.press('Enter');
  await p.keyboard.type('Streets were built for cars. ');
  // second prompt: discarded
  await p.fill('.ai-panel textarea', 'Give me a statistic about traffic deaths');
  await p.click('text=Ask assistant');
  await p.waitForSelector('.suggestion', { timeout: 120000 });
  await p.click('.suggestion >> text=Discard');
  await p.waitForSelector('text=Saved', { timeout: 10000 });
  console.log('editor AI spans:', await p.locator('.editor .ai-text').allTextContents());
  await shot(p, '1-writer');
  const id = p.url().split('/').pop();
  // process 2: reader opens the document
  await p.goto(`${BASE}#/read/${id}`);
  await p.click('.role-card >> text=Teacher');
  await p.waitForSelector('.annotated-document', { timeout: 120000 });
  await shot(p, '2-teacher');
  // process 3: eraser crumbs -> prompt ghost text
  await p.click('.mark.crumbs >> nth=0');
  await p.waitForSelector('.ghost-prompt');
  console.log('ghost prompt:', await p.textContent('.ghost-prompt'));
  await shot(p, '3-prompt');
  // process 4: tape -> earlier generations; glue -> discarded
  await p.click('.passage.clickable >> nth=0');
  console.log('earlier:', (await p.textContent('.ghost-earlier')).slice(0, 200));
  await p.click('.mark.glue >> nth=0');
  console.log('discarded:', (await p.textContent('.ghost-discarded')).slice(0, 200));
  await shot(p, '4-glue');
  await p.keyboard.press('Escape');
  console.log('ghosts after Esc:', await p.locator('.ghost').count());
  // process 5: writer annotates a mark
  await p.goto(`${BASE}#/write/${id}`);
  await p.waitForSelector('.editor');
  await p.click('text=Preview & annotate');
  await p.waitForSelector('.annotated-document', { timeout: 120000 });
  await p.click('.annotated-document .mark.crumbs >> nth=0');
  await p.fill('.annotate-box textarea', 'I kept the AI sentence but added my own experience.');
  await p.click('text=Save rationale');
  await p.waitForSelector('.has-rationale');
  await p.click('text=Try as reader');
  await p.click('.annotated-document .mark.crumbs >> nth=0');
  console.log('rationale ghost:', await p.textContent('.ghost-rationale'));
  await shot(p, '5-rationale');
  // general reader
  await p.goto(`${BASE}#/read/${id}?role=general_reader`);
  await p.waitForSelector('.annotated-document', { timeout: 120000 });
  console.log('general marks: glue', await p.locator('.mark.glue').count(), 'crumbs', await p.locator('.mark.crumbs').count());
  await shot(p, '6-general');
  await b.close();
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
