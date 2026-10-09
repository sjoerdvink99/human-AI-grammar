// Browser walk-through of processes 2–6 (process 1 must have been run).
// Usage: PLAYWRIGHT_DIR=/path/with/node_modules/playwright node scripts/ui-walkthrough.mjs [url] [outdir]
import { createRequire } from 'node:module';
const require = createRequire((process.env.PLAYWRIGHT_DIR || process.cwd()) + '/');
const { chromium } = require('playwright');
const url = process.argv[2] || 'http://localhost:3000';
const out = process.argv[3] || '.';

const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto(url);
await p.click('li[data-doc="d2"]');                       // P2 select r5
await p.click('li[data-aspect="a4"]');                    // P2 select r6 -> r7, r8
await p.screenshot({ path: `${out}/1-evidence.png` });
const select = async (needle) => {
  await p.evaluate((needle) => {
    const view = document.querySelector('#evidence-view');
    const walker = document.createTreeWalker(view, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const i = n.textContent.indexOf(needle);
      if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + needle.length); const s = getSelection(); s.removeAllRanges(); s.addRange(r); break; }
    }
    view.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  }, needle);
  await p.waitForSelector('#sel-toolbar:not([hidden])');
};
await select('The classroom study was small and not controlled.'); // P3 select r9
await p.click('#sel-toolbar [data-act="compare"]');                // P3 model_2 -> tool_2 -> tool_1
await p.waitForSelector('#tab-body svg', { timeout: 120000 });
await p.click('#tab-body [data-act="explain"]');                   // P4
await p.waitForSelector('#tab-body .card', { timeout: 120000 });
await p.screenshot({ path: `${out}/2-passage.png` });
await p.click('[data-tab="scores"]');                              // P5
await p.locator('input[name="c1"]').fill('4');
await p.click('#scores-form button.primary');
await p.waitForTimeout(500);
await select('The classroom study was small and not controlled.'); // P6 select r18
await p.click('#sel-toolbar [data-act="weakness"]');
await select('We release this dataset under an open licence together with our training code.'); // r17
await p.click('#sel-toolbar [data-act="strength"]');
await p.click('[data-rec="minor revision"]');                      // specify r19
await p.click('[data-act="drafts"]');                              // tool_3 -> model_1
await p.waitForSelector('[data-use-draft="0"]', { timeout: 180000 });
await p.screenshot({ path: `${out}/3-drafts.png` });
await p.click('[data-use-draft="0"]');                             // select r22_1
const ed = p.locator('#review-editor');
await ed.fill((await ed.inputValue()) + '\n\nI also ask the authors to report inter-rater agreement.'); // modify r22_2
console.log('edit score', await p.textContent('#edit-score'));    // r23
await p.screenshot({ path: `${out}/4-edit.png` });
const dl = p.waitForEvent('download');
await p.click('[data-verdict="approve"]');                         // r24 -> execute r25
console.log('download', (await dl).suggestedFilename());
await p.waitForTimeout(500);
await p.screenshot({ path: `${out}/5-submitted.png` });
await b.close();
