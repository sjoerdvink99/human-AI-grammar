// Records a synthetic 36s "how to make a peanut butter sandwich" video (canvas + MediaRecorder in headless Chromium).
// Usage: node e2e/makevideo.mjs  -> e2e/sandwich.webm
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('./sandwich.webm', import.meta.url));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const page = await browser.newPage();
const b64 = await page.evaluate(async () => {
  const c = document.createElement('canvas');
  c.width = 640; c.height = 360;
  const g = c.getContext('2d');
  function plate(x, y) { g.fillStyle = '#f2f2f2'; g.strokeStyle = '#999'; g.lineWidth = 3; g.beginPath(); g.ellipse(x + 120, y + 20, 140, 45, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
  function bread(x, y, spread) { g.fillStyle = '#e0b46a'; g.fillRect(x, y, 110, 100); g.fillStyle = '#f7e2b5'; g.fillRect(x + 8, y + 8, 94, 84); if (spread) { g.fillStyle = '#b06a2c'; g.fillRect(x + 14, y + 14, 82, 72); } }
  function jar(x, y, open) { g.fillStyle = '#b06a2c'; g.fillRect(x, y + 20, 100, 120); g.fillStyle = open ? '#888' : '#d33'; g.fillRect(x - 4, y, 108, 24); g.fillStyle = '#fff'; g.fillRect(x + 8, y + 60, 84, 36); g.fillStyle = '#000'; g.font = 'bold 14px sans-serif'; g.fillText('PEANUT', x + 18, y + 76); g.fillText('BUTTER', x + 18, y + 92); }
  function knife(x, y, a) { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = '#c0c4cc'; g.fillRect(0, 0, 120, 16); g.fillStyle = '#3a2a1a'; g.fillRect(120, -2, 60, 20); g.restore(); }
  const scenes = [
    { until: 6, title: 'Gather: bread, peanut butter, knife, plate', draw: () => { plate(80, 250); bread(120, 120); jar(330, 110); knife(470, 160, 0); } },
    { until: 14, title: 'Put two slices of bread on the plate', draw: () => { plate(160, 250); bread(150, 200); bread(300, 200); jar(480, 90); knife(470, 40, 0); } },
    { until: 24, title: 'Spread peanut butter with the knife', draw: (t) => { plate(160, 250); bread(150, 200, true); bread(300, 200); jar(480, 90, true); knife(170 + 40 * Math.sin(t * 3), 170, 0.5); } },
    { until: 32, title: 'Close the sandwich and cut it in half', draw: (t) => { plate(160, 250); bread(220, 200, true); knife(260, 130 + (t % 2) * 20, 1.57); } },
    { until: 37, title: 'Serve on the plate', draw: () => { plate(220, 250); bread(250, 205, true); } },
  ];
  const stream = c.captureStream(15);
  const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 1_500_000 });
  const chunks = [];
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.start(500);
  const t0 = performance.now();
  await new Promise((done) => {
    function frame() {
      const t = (performance.now() - t0) / 1000;
      if (t > 36) return done();
      const s = scenes.find((s) => t < s.until) ?? scenes[scenes.length - 1];
      g.fillStyle = '#7a5a3a'; g.fillRect(0, 0, 640, 360);
      g.fillStyle = '#8a6a4a'; for (let i = 0; i < 6; i++) g.fillRect(0, i * 60 + 28, 640, 4);
      s.draw(t);
      g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(0, 0, 640, 30); g.fillStyle = '#fff'; g.font = '16px sans-serif'; g.fillText(s.title, 10, 21);
      requestAnimationFrame(frame);
    }
    frame();
  });
  rec.stop();
  await new Promise((r) => (rec.onstop = r));
  const buf = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
});
writeFileSync(out, Buffer.from(b64, 'base64'));
await browser.close();
console.log('wrote', out);
