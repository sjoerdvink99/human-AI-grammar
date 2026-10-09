// Browser walkthrough of every process. Requires Playwright (not a project dependency):
//   NODE_PATH=<dir with playwright>/node_modules node scripts/walkthrough.cjs [url] [screenshot-dir]
const { chromium } = require('playwright');
const url = process.argv[2] || 'http://localhost:5173';
const out = process.argv[3] || '.';

(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const p = await b.newPage({ viewport: { width: 1400, height: 1000 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await p.goto(url);

  // Processes 1–2: specify preferences, then modify them
  await p.click('text=Sketch from preferences');
  const tb = await (await p.$('.pref-track')).boundingBox();
  await p.mouse.click(tb.x + 5, tb.y + 15);
  await p.mouse.click(tb.x + tb.width * 0.7, tb.y + 15);
  await p.$$eval('.pref-table input[type=color]', (els) => {
    const el = els[1];
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '#ffee88');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const hb = await (await p.$$('.pref-handle'))[1].boundingBox();
  await p.mouse.move(hb.x + 9, hb.y + 10);
  await p.mouse.down();
  await p.mouse.move(tb.x + tb.width * 0.95, hb.y + 10, { steps: 5 });
  await p.mouse.up();
  console.log('P1-2 preference rows:', await p.$$eval('.pref-table tbody tr', (r) => r.length));
  await p.screenshot({ path: `${out}/1-sketch.png` });

  // Process 3: generate candidates and select one
  await p.click('text=1 · Generate');
  await p.click('button:has-text("Generate candidates")');
  await p.waitForSelector('.candidate');
  console.log('P3 candidates:', await p.$$eval('.candidate', (r) => r.length));
  await p.screenshot({ path: `${out}/2-generate.png` });
  await p.click('.candidate >> nth=2');

  // Process 4: select position, choose colour option
  const bb = await (await p.$('.view canvas.cmap.clickable')).boundingBox();
  await p.mouse.click(bb.x + bb.width * 0.5, bb.y + 20);
  console.log('P4 colour options:', await p.$$eval('.swatch', (r) => r.length));
  await p.click('.swatch >> nth=0');
  console.log('P4 pins:', await p.$$eval('.pin-chip', (r) => r.length));

  // Process 5: drag control points in both charts
  const cb = await (await p.$$('.curve-editor figure:first-child circle'))[2].boundingBox();
  await p.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2);
  await p.mouse.down();
  await p.mouse.move(cb.x + cb.width / 2, cb.y - 40, { steps: 5 });
  await p.mouse.up();
  const abb = await (await p.$$('.curve-editor figure:last-child circle'))[4].boundingBox();
  await p.mouse.move(abb.x + abb.width / 2, abb.y + abb.height / 2);
  await p.mouse.down();
  await p.mouse.move(abb.x + 40, abb.y - 20, { steps: 5 });
  await p.mouse.up();
  console.log('P5 pins after drags:', await p.$$eval('.pin-chip', (r) => r.length));
  await p.screenshot({ path: `${out}/3-refine.png` });

  // Process 6: evaluate, preview, export
  await p.click('text=3 · Evaluate & export');
  await p.waitForSelector('.metric');
  console.log('P6 metrics:', await p.$$eval('.metric', (r) => r.map((m) => m.innerText.replace(/\n/g, ' '))));
  await p.click('text=Export RGB control points');
  console.log('P6 exported rows:', await p.$$eval('.rgb-table tbody tr', (r) => r.length));
  await p.screenshot({ path: `${out}/4-evaluate.png`, fullPage: true });
  console.log('errors:', errs);
  await b.close();
})();
