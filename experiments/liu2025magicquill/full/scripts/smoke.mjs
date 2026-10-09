// End-to-end walk through processes 1, 2 and 3 against a running server (uses the real model CLI).
// Usage: npm start (in another shell), then: node scripts/smoke.mjs [outDir]
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';

const BASE = process.env.BASE || 'http://localhost:3000';
const out = process.argv[2] || '/tmp/systemx-smoke';
await mkdir(out, { recursive: true });

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fb4e8"/><stop offset="1" stop-color="#d9ecf7"/></linearGradient></defs>
<rect width="480" height="210" fill="url(#s)"/><rect y="210" width="480" height="110" fill="#6b9a4e"/>
<rect x="300" y="160" width="110" height="80" fill="#c8a27a"/><polygon points="290,162 355,115 420,162" fill="#8c3b2f"/>
<rect x="80" y="230" width="12" height="50" fill="#5c3d26"/><circle cx="86" cy="220" r="30" fill="#2f6b2f"/></svg>`;
const png = await sharp(Buffer.from(svg)).png().toBuffer();
const image = `data:image/png;base64,${png.toString('base64')}`;
const save = (name, url) => writeFile(`${out}/${name}.png`, Buffer.from(url.split(',')[1], 'base64'));
const post = async (path, body) => {
  const t0 = Date.now();
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  console.log(path, r.status, `${((Date.now() - t0) / 1000).toFixed(1)}s`, j.error || '');
  if (!r.ok) throw new Error(j.error);
  return j;
};
await save('image_1', image);

// process 1: an add stroke sketching a sun (closed circle) + a yellow colour stroke inside it
const circle = [...Array(24).keys()].map((i) => [190 + 28 * Math.cos((i / 23) * 2 * Math.PI), 70 + 28 * Math.sin((i / 23) * 2 * Math.PI)]);
const strokes = [
  { type: 'add', width: 4, color: '#ffffff', points: circle },
  { type: 'color', width: 30, color: '#ffd23f', points: [[178, 70], [202, 70]] },
];
const settings = { strength: 0.8, maskPadding: 10, feather: 5, edgeThreshold: 40 };
const [{ prompt }, cond] = await Promise.all([post('/api/p1/prompt', { image, strokes, settings }), post('/api/p1/conditions', { image, strokes, settings })]);
console.log('prompt_1:', prompt);
for (const k of ['edges', 'edgeCondition', 'colorCondition', 'mask']) await save(`p1_${k}`, cond[k]);
const r1 = await post('/api/generate', { conditionsId: cond.conditionsId, prompt });
await save('p1_image_2', r1.image);

// process 2: refine the prompt, reuse the same conditions
const prompt2 = `${prompt}, with soft glowing rays`;
const r2 = await post('/api/generate', { conditionsId: cond.conditionsId, prompt: prompt2 });
await save('p2_refined_image', r2.image);

// process 3: subtract the tree
const sub = [{ type: 'subtract', width: 40, color: '#ffffff', points: [[86, 200], [86, 270]] }];
const c3 = await post('/api/p3/conditions', { image, strokes: sub, settings });
for (const k of ['edgeCondition', 'colorCondition', 'mask']) await save(`p3_${k}`, c3[k]);
const r3 = await post('/api/generate', { conditionsId: c3.conditionsId });
await save('p3_subtracted_image', r3.image);
console.log('outputs in', out);
