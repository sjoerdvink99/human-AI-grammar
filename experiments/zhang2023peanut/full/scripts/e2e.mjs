// End-to-end walkthrough of all seven processes against a running app (npm run dev or npm start).
// Usage: APP_URL=http://localhost:5173 node scripts/e2e.mjs
import { chromium } from 'playwright';
import fs from 'node:fs/promises';

const URL_ = process.env.APP_URL ?? 'http://localhost:5173';
const shots = 'tests/screenshots';
await fs.mkdir(shots, { recursive: true });
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
page.on('pageerror', (e) => console.error('PAGE ERROR', e.message));
const log = (m) => console.log(`✓ ${m}`);

await page.goto(URL_);
// Process 1: tool decompose
await page.getByTestId('file').setInputFiles('tests/fixtures/sample.webm');
await page.getByTestId('open').click();
await page.getByTestId('frame-canvas').waitFor({ timeout: 120_000 });
log('video decomposed into frames + audio clips and uploaded');

// Process 1: model_1 extract -> model_2 assign -> model_3 evaluate -> tool select (frame 0)
await page.locator('.steps li.done').nth(2).waitFor({ timeout: 240_000 });
const chips = await page.getByTestId('sound-chips').innerText();
const boxes = await page.getByTestId('sounding-boxes').innerText();
log(`models ran on frame 0. sounds: ${chips.replace(/\n/g, ' ')} | sounding boxes: ${boxes.replace(/\n/g, ' ')}`);
await page.screenshot({ path: `${shots}/1-annotate.png` });
// human select + compose + tool compose
const save = page.getByTestId('save-keyframe');
if (await save.isEnabled()) {
  await save.click();
  log('saved model-assisted keyframe on frame 0');
} else {
  // Generative outputs vary: if no box passed the sounding threshold, reveal all detections and pick one.
  await page.getByText('show silent objects').click();
  await page.locator('[data-testid^="box-d"]').first().click();
  if (!(await page.locator('.chip.on').count())) await page.locator('.chip').first().click();
  await save.click();
  log('no box above threshold; picked a filtered detection and saved keyframe on frame 0');
}
await page.waitForTimeout(500);

// Process 3: suggested keyframe (the video end), annotate via Process 2 (manual)
await page.getByTestId('goto-suggested').click();
await page.waitForTimeout(300);
await page.getByTestId('manual-toggle').click();
await page.getByTestId('manual-sound').fill('car engine');
await page.getByTestId('draw-box').click();
const c = await page.getByTestId('frame-canvas').boundingBox();
await page.mouse.move(c.x + c.width * 0.8, c.y + c.height * 0.62);
await page.mouse.down();
await page.mouse.move(c.x + c.width * 0.98, c.y + c.height * 0.9, { steps: 5 });
await page.mouse.up();
await page.getByTestId('save-manual').click();
await page.waitForTimeout(500);
log('process 2: manual sound + drawn box saved as keyframe on the last frame');
const sugg = page.getByTestId('goto-suggested');
if (await sugg.count()) {
  log(`process 3: inconsistent interval → next keyframe suggested: ${await sugg.innerText()}`);
  await sugg.click();
} else log('process 3: no further keyframe suggested');
await page.screenshot({ path: `${shots}/2-propagation.png` });

// Process 4: next-frame mode from frame 0
await page.locator('.framenav input[type=range]').fill('0');
await page.getByTestId('mode-next').click();
if (await page.getByTestId('predict-next').isEnabled()) {
  await page.getByTestId('predict-next').click();
  await page.getByTestId('accept').click();
  await page.waitForTimeout(300);
  await page.getByTestId('accept').click();
  await page.waitForTimeout(300);
  await page.getByTestId('reject').click();
  log('process 4: predicted next frames, accepted two, rejected one');
} else console.log('! frame 0 has no annotation; skipping process 4');

// Process 7: training status
await page.waitForTimeout(4000);
log(`process 7: ${await page.getByTestId('grounding').innerText()}`);

// Process 5: thumbnails
await page.getByTestId('tab-thumbnails').click();
await page.getByTestId('thumb-3').click();
await page.getByTestId('edit-sound').fill('dog barking');
await page.getByTestId('edit-draw').click();
const e = await page.getByTestId('editor').getByTestId('frame-canvas').boundingBox();
await page.mouse.move(e.x + e.width * 0.12, e.y + e.height * 0.5);
await page.mouse.down();
await page.mouse.move(e.x + e.width * 0.32, e.y + e.height * 0.8, { steps: 5 });
await page.mouse.up();
await page.getByTestId('edit-save').click();
await page.waitForTimeout(400);
await page.screenshot({ path: `${shots}/3-thumbnails.png` });
log(`process 5: corrected frame 3 in thumbnail grid → ${await page.getByTestId('thumb-3').innerText()}`);

// Process 6: playback
await page.getByTestId('tab-playback').click();
await page.getByTestId('video').evaluate((v) => { v.currentTime = 1.1; });
await page.waitForTimeout(500);
await page.getByTestId('edit-here').click();
await page.getByTestId('edit-sound').fill('dog barking');
await page.getByTestId('edit-draw').click();
const p = await page.getByTestId('editor').getByTestId('frame-canvas').boundingBox();
await page.mouse.move(p.x + p.width * 0.12, p.y + p.height * 0.5);
await page.mouse.down();
await page.mouse.move(p.x + p.width * 0.3, p.y + p.height * 0.8, { steps: 5 });
await page.mouse.up();
await page.getByTestId('edit-save').click();
await page.waitForTimeout(400);
await page.screenshot({ path: `${shots}/4-playback.png` });
log('process 6: edited the frame at 1.1 s from playback');

// Wait for training to finish and report.
for (let i = 0; i < 40; i++) {
  const txt = await page.getByTestId('grounding').innerText();
  if (!txt.includes('adapting') && /v\d/.test(txt)) break;
  await page.waitForTimeout(3000);
}
log(`process 7 final: ${await page.getByTestId('grounding').innerText()}`);
await browser.close();
