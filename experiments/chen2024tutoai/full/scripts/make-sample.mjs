// Renders a synthetic instructional video (WebM) + SRT transcript into web/public/samples/
// using headless Chromium (canvas + MediaRecorder). Real-time: takes ~50 s.
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';

const SCENES = [
  { t: 4, bg: '#fde68a', title: 'Fluffy pancakes', items: ['🥞'], say: ["Hi! Today we're making fluffy pancakes."] },
  { t: 7, bg: '#bae6fd', title: '', items: ['🥣', '🌾', '🧂'], say: ['First, add the flour and a pinch of salt to a mixing bowl.', 'Stir in two spoons of sugar.'] },
  { t: 6, bg: '#fecaca', title: '', items: ['🥣', '🥚', '🥚'], say: ['Crack two eggs into the bowl.', 'Make sure no shell falls in.'] },
  { t: 7, bg: '#e9d5ff', title: '', items: ['🥛', '🥣', '🥄'], say: ['Pour in the milk and whisk until the batter is smooth.', 'A few small lumps are fine.'] },
  { t: 6, bg: '#bbf7d0', title: '', items: ['🍳', '🧈', '🔥'], say: ['Heat a frying pan over medium heat.', 'Melt a little butter in the pan.'] },
  { t: 7, bg: '#fed7aa', title: '', items: ['🥣', '🍳'], say: ['Ladle some batter into the frying pan.', 'Wait until bubbles appear on the surface.'] },
  { t: 6, bg: '#c7d2fe', title: '', items: ['🍳', '🥞', '🍴'], say: ['Flip the pancake with a spatula.', 'Cook the other side for one minute.'] },
  { t: 6, bg: '#fbcfe8', title: '', items: ['🍽️', '🥞', '🍯'], say: ['Stack the pancakes on a plate and drizzle with maple syrup.', 'Enjoy!'] },
];

const fmt = (s) => {
  const ms = Math.round((s % 1) * 1000), sec = Math.floor(s) % 60, m = Math.floor(s / 60);
  return `00:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
};

let srt = '', n = 1, t0 = 0;
for (const sc of SCENES) {
  const per = sc.t / sc.say.length;
  sc.say.forEach((line, i) => {
    srt += `${n++}\n${fmt(t0 + i * per)} --> ${fmt(t0 + (i + 1) * per - 0.1)}\n${line}\n\n`;
  });
  t0 += sc.t;
}

const browser = await chromium.launch();
const page = await browser.newPage();
const b64 = await page.evaluate(async (scenes) => {
  const c = document.createElement('canvas');
  c.width = 640; c.height = 360;
  const ctx = c.getContext('2d');
  const stream = c.captureStream(25);
  const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 1_500_000 });
  const chunks = [];
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.start(500);
  const total = scenes.reduce((a, s) => a + s.t, 0);
  const start = performance.now();
  await new Promise((resolve) => {
    const draw = () => {
      const el = (performance.now() - start) / 1000;
      if (el >= total) return resolve();
      let acc = 0, sc = scenes[0], local = 0;
      for (const s of scenes) { if (el < acc + s.t) { sc = s; local = el - acc; break; } acc += s.t; }
      ctx.fillStyle = sc.bg; ctx.fillRect(0, 0, 640, 360);
      ctx.fillStyle = '#8b5a2b'; ctx.fillRect(0, 260, 640, 100); // counter top
      sc.items.forEach((it, i) => {
        const x = 110 + i * 200 + Math.sin(local * 2 + i) * 8;
        ctx.font = '110px "Apple Color Emoji", "Noto Color Emoji", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(it, x, 250);
      });
      if (sc.title) { ctx.fillStyle = '#1f2937'; ctx.font = 'bold 40px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(sc.title, 320, 70); }
      requestAnimationFrame(draw);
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
}, SCENES);
await browser.close();

await mkdir('web/public/samples', { recursive: true });
await writeFile('web/public/samples/pancakes.webm', Buffer.from(b64, 'base64'));
await writeFile('web/public/samples/pancakes.srt', srt);
console.log('wrote web/public/samples/pancakes.webm and pancakes.srt');
