// Generates tests/fixtures/sample.webm: 8 s, a barking dog (0–4 s) then a car engine as the car drives off (4–8 s).
// Uses headless Chromium (Playwright): canvas + WebAudio recorded with MediaRecorder.
import { chromium } from 'playwright';
import fs from 'node:fs/promises';

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
await page.setContent('<canvas id="c" width="640" height="360"></canvas>');
const b64 = await page.evaluate(async () => {
  const c = document.getElementById('c');
  const ctx = c.getContext('2d');
  const ac = new AudioContext();
  const dest = ac.createMediaStreamDestination();
  const stream = new MediaStream([...c.captureStream(25).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus' });
  const chunks = [];
  rec.ondataavailable = (e) => chunks.push(e.data);

  const t0 = ac.currentTime + 0.2;
  // Dog barks: short noisy harmonic bursts.
  for (let k = 0; k < 7; k++) {
    const t = t0 + 0.3 + k * 0.5;
    const o = ac.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(520, t);
    o.frequency.exponentialRampToValueAtTime(300, t + 0.15);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.6, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 1200; bp.Q.value = 0.8;
    o.connect(bp).connect(g).connect(dest);
    o.start(t); o.stop(t + 0.2);
  }
  // Car engine: low rumble from 4 s.
  const eng = ac.createOscillator();
  eng.type = 'sawtooth'; eng.frequency.value = 70;
  const lfo = ac.createOscillator(); lfo.frequency.value = 9;
  const lfoG = ac.createGain(); lfoG.gain.value = 12;
  lfo.connect(lfoG).connect(eng.frequency);
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400;
  const eg = ac.createGain();
  eg.gain.setValueAtTime(0, t0 + 4);
  eg.gain.linearRampToValueAtTime(0.5, t0 + 4.2);
  eng.connect(lp).connect(eg).connect(dest);
  eng.start(t0 + 3.9); lfo.start(t0 + 3.9);

  rec.start();
  const start = performance.now();
  await new Promise((done) => {
    const draw = () => {
      const t = (performance.now() - start) / 1000;
      const sky = ctx.createLinearGradient(0, 0, 0, 360);
      sky.addColorStop(0, '#9fd3ff'); sky.addColorStop(1, '#e8f6ff');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, 640, 360);
      ctx.fillStyle = '#6cbf4f'; ctx.fillRect(0, 250, 640, 110);
      ctx.fillStyle = '#777'; ctx.fillRect(0, 290, 640, 40);
      ctx.font = '96px "Apple Color Emoji", "Noto Color Emoji", sans-serif';
      ctx.textBaseline = 'alphabetic';
      // Dog: hops slightly while barking.
      const barking = t < 4.0;
      const hop = barking ? Math.abs(Math.sin(t * Math.PI * 2)) * 10 : 0;
      ctx.fillText('🐕', 90, 270 - hop);
      // Car: parked until 4 s, then drives right.
      const cx = t < 4 ? 380 : 380 + (t - 4) * 45;
      ctx.fillText('🚗', cx, 320);
      ctx.font = '22px sans-serif';
      ctx.fillStyle = '#334';
      ctx.fillText('🌳', 560, 240);
      if (t < 8.2) requestAnimationFrame(draw); else done();
    };
    draw();
  });
  rec.stop();
  await new Promise((r) => (rec.onstop = r));
  const blob = new Blob(chunks, { type: 'video/webm' });
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
});
await fs.mkdir('tests/fixtures', { recursive: true });
await fs.writeFile('tests/fixtures/sample.webm', Buffer.from(b64, 'base64'));
console.log('wrote tests/fixtures/sample.webm');
await browser.close();
