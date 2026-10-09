// End-to-end walkthrough of all seven processes in a real browser (Playwright Chromium).
// 1. synthesises a short recipe video (canvas drawings + macOS `say` narration + noise),
// 2. drives the UI: ingest, camera observation, ask, follow-up, memory, clip, playback,
// 3. one spoken question through fake microphone input.
// Usage: server running on :3001 (npm run build && npm start), then `node scripts/e2e.mjs`.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = process.env.BASE ?? 'http://localhost:3001';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sysx-e2e-'));
const exe = process.env.CHROMIUM ?? path.join(os.homedir(), 'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');

const narration = [
  'Today we make shakshuka. First, dice one onion and one red pepper on the board.',
  'Fry the onion and pepper in olive oil for five minutes. Then add a can of tomatoes and a teaspoon of cumin.',
  'Make four wells in the sauce and crack four eggs into them. Cover and cook for six minutes.',
];
const wavs = narration.map((t, i) => {
  const f = path.join(tmp, `n${i}.wav`);
  execFileSync('say', ['-o', f, '--data-format=LEI16@22050', t]);
  return fs.readFileSync(f).toString('base64');
});
const questionWav = path.join(tmp, 'q.wav');
execFileSync('say', ['-o', questionWav, '--data-format=LEI16@48000', 'How many eggs do I need?']);

const browser = await chromium.launch({
  executablePath: exe,
  headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${questionWav}`, '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
page.on('console', (m) => m.type() === 'error' && console.log('[browser]', m.text()));
await page.goto(BASE);

// ---- synthesise the recipe video in the page
console.log('synthesising test video…');
const b64 = await page.evaluate(async (wavs) => {
  const SCENE = 9;
  const c = document.createElement('canvas'); c.width = 640; c.height = 360;
  const g = c.getContext('2d');
  const ac = new AudioContext();
  const dest = ac.createMediaStreamDestination();
  const bufs = await Promise.all(wavs.map((w) => ac.decodeAudioData(Uint8Array.from(atob(w), (ch) => ch.charCodeAt(0)).buffer)));
  const stream = new MediaStream([...c.captureStream(25).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus' });
  const chunks = [];
  rec.ondataavailable = (e) => chunks.push(e.data);
  const draw = (scene, t) => {
    g.fillStyle = ['#d9b38c', '#3a3a3a', '#3a3a3a'][scene]; g.fillRect(0, 0, 640, 360);
    if (scene === 0) { // cutting board, onion, pepper, knife
      g.fillStyle = '#b07a43'; g.fillRect(120, 80, 400, 220);
      g.fillStyle = '#f2e6c9'; for (let i = 0; i < 8; i++) { g.beginPath(); g.arc(200 + i * 14, 190 + (i % 2) * 12, 9, 0, 7); g.fill(); }
      g.fillStyle = '#d0281e'; g.beginPath(); g.ellipse(400, 180, 45, 55, 0, 0, 7); g.fill();
      g.fillStyle = '#ccc'; g.fillRect(260 + Math.sin(t * 6) * 20, 120, 120, 14);
    } else { // pan on stove
      g.fillStyle = '#111'; g.beginPath(); g.arc(320, 180, 150, 0, 7); g.fill();
      g.fillStyle = scene === 1 ? (t < 4 ? '#c99a3e' : '#b8321f') : '#b8321f'; g.beginPath(); g.arc(320, 180, 135, 0, 7); g.fill();
      if (scene === 1 && t < 4) { g.fillStyle = '#f2e6c9'; for (let i = 0; i < 30; i++) { g.fillRect(220 + (i * 37) % 200, 110 + (i * 53) % 140, 10, 10); } }
      if (scene === 2) for (const [x, y] of [[260, 130], [380, 130], [260, 230], [380, 230]]) {
        g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 32, 0, 7); g.fill();
        g.fillStyle = '#f5b400'; g.beginPath(); g.arc(x, y, 13, 0, 7); g.fill();
      }
    }
    g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(0, 320, 640, 40);
    g.fillStyle = '#fff'; g.font = '18px sans-serif';
    g.fillText(['Dice onion and red pepper', 'Fry in olive oil, add tomatoes + cumin', 'Crack 4 eggs, cover 6 min'][scene], 16, 346);
  };
  rec.start();
  const t0 = ac.currentTime + 0.1;
  bufs.forEach((b, i) => { const s = ac.createBufferSource(); s.buffer = b; s.connect(dest); s.start(t0 + i * SCENE + 0.3); });
  // sizzling noise in scene 2
  const noise = ac.createBuffer(1, ac.sampleRate * SCENE, ac.sampleRate);
  const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.08;
  const ns = ac.createBufferSource(); ns.buffer = noise; const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3000;
  ns.connect(hp).connect(dest); ns.start(t0 + SCENE);
  const start = performance.now();
  await new Promise((res) => {
    const loop = () => {
      const t = (performance.now() - start) / 1000;
      if (t >= SCENE * 3) return res();
      draw(Math.floor(t / SCENE), t % SCENE);
      requestAnimationFrame(loop);
    };
    loop();
  });
  rec.stop();
  await new Promise((r) => (rec.onstop = r));
  const blob = new Blob(chunks, { type: 'video/webm' });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}, wavs);
const videoPath = path.join(tmp, 'shakshuka.webm');
fs.writeFileSync(videoPath, Buffer.from(b64, 'base64'));
console.log('video', videoPath, fs.statSync(videoPath).size, 'bytes');

// ---- process 1
await page.setInputFiles('input[type=file][accept="video/*"]', videoPath);
await page.fill('input[placeholder="e.g. Shakshuka"]', 'Shakshuka (test)');
await page.click('text=Analyse video');
const t1 = Date.now();
await page.waitForSelector('.cook', { timeout: 600_000 });
console.log(`process 1 done in ${((Date.now() - t1) / 1000).toFixed(0)} s`);
await page.screenshot({ path: path.join(tmp, '1-cook.png') });
const segs = await page.locator('.timeline li').count();
console.log('recipe_knowledge segments:', segs);

// ---- process 2: camera = the same video, one observation
await page.locator('label.button input[type=file]').setInputFiles(videoPath);
await page.waitForTimeout(12000); // reach the eggs scene
await page.click('text=Observe once');
await page.waitForSelector('.observation', { timeout: 240_000 });
console.log('scene_observation:', await page.locator('.observation p').first().innerText());
console.log('alignment:', await page.locator('.observation .status').innerText(), '| alert:', await page.locator('.observation .alert').count());

async function typed(mode, text, waitSel) {
  await page.selectOption('.typed select', mode);
  await page.fill('.typed input', text);
  await page.click('.typed button[type=submit]');
  await page.waitForFunction((sel) => !document.querySelector('.thinking') && document.querySelectorAll(sel).length > 0, waitSel, { timeout: 240_000 });
}

// ---- process 3 by voice (fake microphone plays the question)
await page.click('.mode:has-text("Ask")');
await page.waitForTimeout(3500);
await page.click('.mode:has-text("Ask")');
await page.waitForSelector('.turn-ask', { timeout: 60_000 });
await page.waitForFunction(() => !document.querySelector('.thinking'), null, { timeout: 240_000 });
console.log('voice query:', await page.locator('.turn-ask .you-said').first().innerText());
console.log('answer_1:', await page.locator('.turn-ask .answer-text').first().innerText());

// ---- process 4
await typed('followup', 'Can you say that shorter?', '.turn-ask .answer.old');
await page.waitForFunction(() => document.querySelectorAll('.turn-ask .answer').length >= 2, null, { timeout: 240_000 });
console.log('answer_2:', await page.locator('.turn-ask .answer.latest .answer-text').first().innerText());

// ---- process 5
await typed('memory', 'What have I done so far?', '.turn-memory .answer');
console.log('memory_answer:', await page.locator('.turn-memory .answer-text').innerText());

// ---- process 6
await typed('clip', 'Show me how to crack the eggs', '.turn-clip .answer');
console.log('clip_selection:', await page.locator('.turn-clip .answer').innerText());
await page.waitForTimeout(1500);

// ---- process 7
await typed('playback', 'pause', '.turn-playback');
console.log('playback:', await page.locator('.turn-playback').last().innerText());
await typed('playback', 'play it again slower', '.turn-playback');
console.log('playback:', await page.locator('.turn-playback').last().innerText());
console.log('memory version:', await page.locator('.memory h3 .tag').innerText());
await page.screenshot({ path: path.join(tmp, '2-after.png') });
console.log('screenshots in', tmp);
await browser.close();
