// End-to-end walkthrough of both processes in headless Chromium.
// Generates synthetic "patient" videos (a figure doing an arm raise at different grades),
// adds training videos and selects exemplars (process 1), runs an assessment and
// confirms a final grade (process 2). Uses the real Claude CLI for every model step.
//   CHROME=/path/to/chrome node scripts/e2e.mjs
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 3111;
const DATA = '/tmp/sx-e2e-data';
const VIDS = '/tmp/sx-e2e-videos';
fs.rmSync(DATA, { recursive: true, force: true });
fs.mkdirSync(VIDS, { recursive: true });

const server = spawn('node', ['server/index.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA }, stdio: 'inherit' });
await new Promise((r) => setTimeout(r, 1200));
const base = `http://localhost:${PORT}`;
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
page.on('pageerror', (e) => console.error('PAGE ERROR', e.message));
page.on('console', (m) => m.type() === 'error' && console.error('console:', m.text()));
await page.goto(base);

// ---- synthetic videos rendered with the app's own animation clips
async function makeVideo(grade, name) {
  const b64 = await page.evaluate(async ({ grade }) => {
    const { matchAnimation, poseAt } = await import('/shared/animations.js');
    const { BONES } = await import('/shared/cmas.js');
    const clip = matchAnimation('arm_raise', grade);
    const c = document.createElement('canvas'); c.width = 640; c.height = 400;
    const ctx = c.getContext('2d');
    const rec = new MediaRecorder(c.captureStream(20), { mimeType: 'video/webm' });
    const chunks = []; rec.ondataavailable = (e) => chunks.push(e.data);
    rec.start();
    const t0 = performance.now(); const D = 3000;
    await new Promise((done) => {
      const draw = () => {
        const ph = (performance.now() - t0) / D;
        ctx.fillStyle = '#d9d2c5'; ctx.fillRect(0, 0, 640, 400); // wall
        ctx.fillStyle = '#8a6f52'; ctx.fillRect(0, 300, 640, 100); // floor
        const pose = poseAt(clip, Math.min(ph, 0.999));
        const P = (j) => [200 + pose[j][0] * 260, 330 - pose[j][1] * 260];
        ctx.strokeStyle = '#2b4c7e'; ctx.lineWidth = 16; ctx.lineCap = 'round';
        for (const [a, b] of BONES) { ctx.beginPath(); ctx.moveTo(...P(a)); ctx.lineTo(...P(b)); ctx.stroke(); }
        ctx.fillStyle = '#e8b796'; ctx.beginPath(); ctx.arc(...P('head'), 20, 0, 7); ctx.fill();
        if (ph < 1) requestAnimationFrame(draw); else done();
      };
      draw();
    });
    rec.stop(); await new Promise((r) => { rec.onstop = r; });
    const buf = await new Blob(chunks).arrayBuffer();
    let s = ''; new Uint8Array(buf).forEach((x) => { s += String.fromCharCode(x); });
    return btoa(s);
  }, { grade });
  const file = path.join(VIDS, name);
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
  return file;
}
const g1 = await makeVideo(1, 'train_arm_g1.webm');
const g3 = await makeVideo(3, 'train_arm_g3.webm');
const patient = await makeVideo(2, 'patient_arm.webm');
console.log('videos generated');

// ---- process 1: add training videos, select exemplars
await page.click('[data-tab=exemplars]');
async function addTraining(file, grade) {
  const panel = page.locator('#tab-exemplars .panel').first();
  await panel.locator('input[type=file]').setInputFiles(file);
  await panel.locator('select').first().selectOption('arm_raise');
  await panel.locator('select').nth(1).selectOption(String(grade));
  await panel.getByRole('button', { name: 'Add to training dataset' }).click();
  await page.waitForFunction((n) => document.querySelectorAll('#tab-exemplars .card').length >= n, grade === 1 ? 1 : 2, { timeout: 30000 });
}
await addTraining(g1, 1);
await addTraining(g3, 3);
for (let i = 0; i < 2; i++) {
  await page.locator('#tab-exemplars button.star:not(.on)').first().click();
  await page.waitForTimeout(400);
}
console.log('exemplars:', await page.locator('#tab-exemplars .card.exemplar').count());
await page.screenshot({ path: path.join(VIDS, 'process1.png'), fullPage: true });

// ---- process 2: assess the patient video
await page.click('[data-tab=assess]');
const np = page.locator('#tab-assess .panel').first();
await np.locator('select').selectOption('arm_raise');
await np.locator('input[type=file]').setInputFiles(patient);
await np.getByRole('button', { name: 'Assess recorded action' }).click();
await page.waitForSelector('#run-detail .steps', { timeout: 30000 });
const runId = (await (await fetch(`${base}/api/runs`)).json())[0].id;
console.log('run', runId);
let run;
for (;;) {
  run = await (await fetch(`${base}/api/runs/${runId}`)).json();
  console.log(run.status, run.steps.map((s) => `${s.key}:${s.status}`).join(' '));
  if (!['running', 'pending'].includes(run.status)) break;
  await new Promise((r) => setTimeout(r, 10000));
}
if (run.status !== 'review') { console.error('FAILED', run.error, run.steps.filter((s) => s.error)); }
else {
  await page.waitForSelector('.gradebtns button', { timeout: 20000 });
  await page.locator('.layers input').nth(2).check(); // patient pose
  await page.locator('.layers input').nth(3).check(); // heatmap
  await page.getByRole('button', { name: '▶ Play' }).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(VIDS, 'process2.png'), fullPage: true });
  await page.locator('.gradebtns button').nth(2).click();
  await page.getByRole('button', { name: 'Confirm final grade' }).click();
  await page.waitForTimeout(1000);
  console.log('assessments:', JSON.stringify(await (await fetch(`${base}/api/assessments`)).json()));
  console.log('machine grade:', JSON.stringify(run.state.machine_grade));
}
await browser.close();
server.kill();
