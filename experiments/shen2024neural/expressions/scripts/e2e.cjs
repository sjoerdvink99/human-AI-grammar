// End-to-end walkthrough of every process in the design (requires `npm run dev` running).
// Usage: node scripts/e2e.cjs   — screenshots go to .tmp/shots
const { chromium } = require('playwright');
const SHOTS = require('path').join(__dirname, '..', '.tmp', 'shots');
require('fs').mkdirSync(SHOTS, { recursive: true });

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1500, height: 1000 } });
  p.on('pageerror', (e) => console.log('pageerror:', e.message));
  p.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()));
  const shot = (n) => p.screenshot({ path: `${SHOTS}/${n}.png` });
  const idle = async (label) => {
    const t = Date.now();
    await p.waitForTimeout(500);
    await p.waitForFunction(() => !document.querySelector('.working'), null, { timeout: 600000 });
    console.log(`${label}: done in ${((Date.now() - t) / 1000).toFixed(0)}s`);
  };
  const drag = async (box, pts) => {
    await p.mouse.move(box.x + pts[0][0] * box.width, box.y + pts[0][1] * box.height);
    await p.mouse.down();
    for (const [x, y] of pts.slice(1)) await p.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 4 });
    await p.mouse.up();
  };
  const btn = (name) => p.getByRole('button', { name, exact: false }).first();
  const errors = async () => (await p.locator('.trace li.error').count());

  await p.goto('http://localhost:5173');
  await p.evaluate(() => localStorage.clear());
  await p.reload();
  await p.waitForTimeout(800);

  // P1
  await btn('＋ Canvas').click();
  const pad = await p.locator('.pad').boundingBox();
  // house: walls + roof
  await drag(pad, [[0.1, 0.9], [0.1, 0.55], [0.45, 0.55], [0.45, 0.9], [0.1, 0.9]]);
  await drag(pad, [[0.07, 0.56], [0.275, 0.35], [0.48, 0.56]]);
  // tree: trunk + crown
  await drag(pad, [[0.75, 0.9], [0.75, 0.6]]);
  await drag(pad, [[0.75, 0.6], [0.6, 0.45], [0.65, 0.25], [0.75, 0.15], [0.88, 0.25], [0.9, 0.45], [0.75, 0.6]]);
  await btn('Select unplaced').click();
  await btn('Place 4 strokes').click();
  await p.waitForTimeout(500);
  await shot('1-placed');

  // P3
  await btn('Render Canvas 1').click();
  await p.locator('.render-card textarea').fill('a small red cottage next to a round green tree');
  await btn('Generate sketch image').click();
  // P2 in parallel
  await p.locator('.studio textarea').first().fill('a lighthouse on a rocky island with a sailboat and seagulls');
  await btn('Generate image (model_1)').click();
  await idle('P2+P3');
  await shot('2-generated');

  // P7
  await p.locator('.gallery figure', { hasText: 'sketch_image_1' }).first().click();
  await btn('Lift sketch image into the scene').click();
  await idle('P7');
  await shot('3-lifted');

  // P10–P15, P17, P9 on text_image_1 (fired concurrently)
  const selectText = async () => { await p.locator('.gallery figure', { hasText: 'text_image_1' }).first().click(); await p.locator('.studio').evaluate((e) => (e.scrollTop = 0)); };
  const region = async (r) => { await p.locator('.region').scrollIntoViewIfNeeded(); const box = await p.locator('.region').boundingBox(); await drag(box, [[r[0], r[1]], [r[2], r[3]]]); };
  await selectText();
  await region([0.3, 0.1, 0.7, 0.75]);
  await btn('Extract asset from region').click();
  await btn('Inpaint region').click();
  await selectText();
  for (const name of ['Outpaint']) { await btn(name).click(); await selectText(); }
  await btn('Variation').click(); await selectText();
  await btn('To sketch').click(); await selectText();
  await btn('Contours').click(); await selectText();
  await p.getByPlaceholder('Style, e.g.').fill('watercolor');
  await btn('Restyle').click(); await selectText();
  await btn('Split into depth layers').click(); await selectText();
  // P8: region + target point
  await region([0.3, 0.1, 0.7, 0.75]);
  await btn('Pick target in 3D').click();
  const vp = await p.locator('.viewport').boundingBox();
  await p.mouse.click(vp.x + vp.width * 0.3, vp.y + vp.height * 0.85);
  await p.waitForTimeout(300);
  await btn('Place region in scene').click();
  await idle('P8–P15, P17');
  await shot('4-edits');

  // P4 + P6
  await p.locator('.tabs button', { hasText: 'View → image' }).click();
  await btn('Capture current view').click();
  await p.locator('.render-card textarea').fill('a cozy cottage and tree in a meadow, storybook style');
  await btn('Generate view image').click();
  // P5 concurrently
  await p.locator('.tabs button', { hasText: 'Overlay' }).click();
  await btn('Start overlay sketch').click();
  const fr = await p.locator('.frame-draw').boundingBox();
  await drag(fr, [[0.6, 0.2], [0.7, 0.1], [0.8, 0.2], [0.7, 0.3], [0.6, 0.2]]);
  await btn('Finish overlay').click();
  await p.locator('.render-card textarea').fill('a hot-air balloon floating in the sky');
  await btn('Generate referenced image').click();
  // P16 concurrently
  await p.locator('.tabs button', { hasText: 'Semantic' }).click();
  await btn('Start painting').click();
  const fr2 = await p.locator('.frame-draw').boundingBox();
  await drag(fr2, [[0.05, 0.1], [0.95, 0.1], [0.95, 0.25], [0.05, 0.25]]);
  await p.locator('.label-chip', { hasText: 'mountain' }).click();
  await drag(fr2, [[0.1, 0.5], [0.3, 0.35], [0.5, 0.5], [0.7, 0.3], [0.9, 0.5]]);
  await p.locator('.label-chip', { hasText: 'water' }).click();
  await drag(fr2, [[0.05, 0.85], [0.95, 0.85]]);
  await btn('Generate image (model_6)').click();
  // P18 concurrently
  await p.locator('.tabs button', { hasText: 'Sky' }).click();
  await p.getByPlaceholder('e.g. warm sunset').fill('warm sunset with long pink clouds');
  await btn('Generate sky').click();
  await idle('P4, P5, P16, P18');
  await shot('5-views');

  // P6
  await p.locator('.gallery figure', { hasText: 'view_image_1' }).first().click();
  await btn('Pick target').click();
  await p.mouse.click(vp.x + vp.width * 0.75, vp.y + vp.height * 0.8);
  await p.waitForTimeout(300);
  await btn('Place view image').click();
  await p.waitForTimeout(800);

  // P19
  await p.locator('.tabs button', { hasText: 'Tour' }).click();
  await btn('Bookmark this view').click();
  await p.mouse.move(vp.x + vp.width / 2, vp.y + vp.height / 2);
  await p.mouse.down(); await p.mouse.move(vp.x + vp.width / 2 + 250, vp.y + vp.height / 2, { steps: 10 }); await p.mouse.up();
  await btn('Bookmark this view').click();
  await p.locator('input[type=number]').first().fill('1');
  await btn('Record tour').click();
  await p.waitForSelector('video.tour', { timeout: 30000 }).catch(() => console.log('no tour video'));
  await shot('6-final');

  await btn('Process trace').click();
  await p.waitForTimeout(300);
  await shot('7-trace');
  const trace = await p.locator('.trace li').allInnerTexts();
  console.log(trace.reverse().join('\n'));
  console.log('errors:', await errors());
  await b.close();
})();
