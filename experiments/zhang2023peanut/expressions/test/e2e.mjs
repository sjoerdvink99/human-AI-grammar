// End-to-end walk through all seven processes in a real browser, with real model calls.
// Not part of `npm test` (slow, needs Chromium). Usage:
//   PORT=5199 DATA_DIR=/tmp/sysx-data npm start &
//   PLAYWRIGHT_CORE=/path/to/playwright-core/index.mjs CHROMIUM=/path/to/Chromium OUT=/tmp/sysx-e2e node test/e2e.mjs
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
import { writeFileSync, mkdirSync } from 'node:fs';
const OUT = process.env.OUT || '/tmp/sysx-e2e';
mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || 'http://localhost:5199';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
page.on('console', (m) => console.log('[page]', m.type(), m.text()));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(BASE);

// Test video, made in the browser: a dog moving with bark bursts, a parked car with engine rumble.
const b64 = await page.evaluate(async () => {
  const c = Object.assign(document.createElement('canvas'), { width: 640, height: 360 });
  const ctx = c.getContext('2d');
  const ac = new AudioContext();
  const dest = ac.createMediaStreamDestination();
  const osc = ac.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 60;
  const og = ac.createGain(); og.gain.value = 0.15; osc.connect(og).connect(dest); osc.start();
  const bark = ac.createOscillator(); bark.type = 'square'; bark.frequency.value = 600;
  const bg = ac.createGain(); bg.gain.value = 0; bark.connect(bg).connect(dest); bark.start();
  for (let t = 0.3; t < 4; t += 0.8) { bg.gain.setValueAtTime(0.4, ac.currentTime + t); bg.gain.setValueAtTime(0, ac.currentTime + t + 0.2); }
  const stream = new MediaStream([...c.captureStream(25).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus' });
  const chunks = []; rec.ondataavailable = (e) => chunks.push(e.data);
  const t0 = performance.now();
  rec.start(100);
  await new Promise((done) => {
    (function draw() {
      const t = (performance.now() - t0) / 1000;
      ctx.fillStyle = '#9fd3f5'; ctx.fillRect(0, 0, 640, 220); ctx.fillStyle = '#7cc46a'; ctx.fillRect(0, 220, 640, 140);
      ctx.font = '120px "Apple Color Emoji"'; ctx.fillText('🐕', 60 + t * 60, 300); ctx.fillText('🚗', 420, 200);
      if (t < 4) requestAnimationFrame(draw); else done();
    })();
  });
  rec.stop(); await new Promise((r) => (rec.onstop = r));
  const u = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer());
  let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s);
});
writeFileSync(`${OUT}/test.webm`, Buffer.from(b64, 'base64'));

// Process 1: tool decompose
await page.setInputFiles('#file', `${OUT}/test.webm`);
await page.waitForFunction(() => !document.querySelector('#detect').disabled, null, { timeout: 60000 });
console.log('status:', await page.textContent('#status'));
const n = Number((await page.textContent('#status')).match(/^(\d+) frames/)[1]);
const tl = await page.locator('#timeline').boundingBox();
const clickFrame = (i) => page.mouse.click(tl.x + (i + 0.5) * tl.width / n, tl.y + 17);

// Process 1: tool select -> model_1 -> model_2 -> model_3 -> tool select -> human select/compose -> tool compose
await clickFrame(1);
await page.click('#detect');
await page.waitForFunction(() => { const b = document.querySelector('#detect'); return b.textContent === 'Regenerate' && !b.disabled; }, null, { timeout: 600000 });
console.log('pipeline:', await page.textContent('#pipeline'));
console.log('candidates:', await page.textContent('#cand-table'));
await page.screenshot({ path: `${OUT}/02-detected.png` });
if (!(await page.locator('.cand').count())) { await page.fill('#threshold', '0'); await page.dispatchEvent('#threshold', 'input'); }
console.log('sounding boxes:', await page.locator('.cand').count());
await page.locator('.cand').first().click();
await page.click('#save-keyframe');
console.log('after kf1:', await page.textContent('#consistency'), '|', await page.textContent('#next-kf'));

// Process 2: human specify -> human select (draw) -> human compose -> tool compose
await clickFrame(6);
await page.selectOption('#manual-sound', 'dog_bark');
await page.click('#draw-box');
const fc = await page.locator('#frame-canvas').boundingBox();
await page.mouse.move(fc.x + fc.width * 0.5, fc.y + fc.height * 0.45);
await page.mouse.down(); await page.mouse.move(fc.x + fc.width * 0.75, fc.y + fc.height * 0.85, { steps: 5 }); await page.mouse.up();
await page.click('#save-manual');
// Process 3 runs after each save
console.log('after kf2:', await page.textContent('#consistency'), '|', await page.textContent('#next-kf'));
await page.screenshot({ path: `${OUT}/03-keyframes.png` });

// Process 4: tool expand (track) -> human evaluate -> tool compose
await clickFrame(1);
await page.click('#step-start');
console.log('step:', await page.textContent('#step-info'));
await page.click('#step-confirm');
console.log('step2:', await page.textContent('#step-info'));
await page.screenshot({ path: `${OUT}/04-step.png` });
await page.click('#step-reject');

// Process 5: tool translate (grid) -> human select -> human modify
await page.click('[data-tab=grid]');
await page.locator('.thumb').nth(4).click();
await page.selectOption('#grid-editor select', 'engine');
await page.click('#grid-editor [data-a=apply]');
console.log('grid caption 4:', await page.locator('.thumb').nth(4).textContent());
await page.screenshot({ path: `${OUT}/05-grid.png` });

// Process 6: tool compose (annotated video) -> human select -> human modify
await page.click('[data-tab=player]');
await page.evaluate(async () => { const v = document.querySelector('#player-video'); v.currentTime = 1.2; await new Promise((r) => (v.onseeked = r)); v.dispatchEvent(new Event('pause')); });
await page.waitForTimeout(300);
await page.selectOption('#player-editor select', 'horn');
await page.click('#player-editor [data-a=apply]');
console.log('player editor:', (await page.textContent('#player-editor')).slice(0, 90));
await page.screenshot({ path: `${OUT}/06-player.png` });

// Process 7: model_3 train
await page.click('[data-tab=model]');
await page.click('#train');
await page.waitForFunction(() => !/Training/.test(document.querySelector('#train-status').textContent), null, { timeout: 10000 });
console.log('train:', await page.textContent('#train-status'), '|', await page.textContent('#params'));
await page.screenshot({ path: `${OUT}/07-model.png` });
await browser.close();
