// End-to-end walk through all three processes against a running server (npm run dev:server).
// Usage: npx tsx scripts/smoke.ts  → writes intermediate images to .tmp/smoke/
import { mkdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { pngToDataUrl, svgToPng, TILE } from '../server/images';
import type { View } from '../shared/types';

const API = process.env.API ?? 'http://localhost:8787';
const out = '.tmp/smoke';
mkdirSync(out, { recursive: true });
const save = (name: string, dataUrl: string) => writeFileSync(`${out}/${name}.png`, Buffer.from(dataUrl.split(',')[1], 'base64'));
async function post(path: string, body: unknown): Promise<any> {
  const t = Date.now();
  const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j: any = await r.json();
  console.log(`${path} ${r.status} ${((Date.now() - t) / 1000).toFixed(1)}s`);
  if (!r.ok) throw new Error(j.error);
  return j;
}

const ref = pngToDataUrl(svgToPng(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#fff"/>
<rect x="150" y="150" width="200" height="240" rx="20" fill="#1f8a8a"/><ellipse cx="250" cy="150" rx="100" ry="22" fill="#e8f4f4" stroke="#1f8a8a" stroke-width="6"/>
<path d="M350 200 q70 0 70 70 q0 70 -70 70" fill="none" stroke="#1f8a8a" stroke-width="22"/><polygon points="250,240 262,270 294,270 268,288 278,318 250,300 222,318 232,288 206,270 238,270" fill="#ffd23f"/></svg>`, 512, 512, '#fff'));
save('reference', ref);
const description = 'A teal ceramic coffee mug with a white rim, a round handle on its right side, and a yellow star logo on the front.';

const { views } = await post('/api/p1/generate', { referenceImage: ref, description });
views.forEach((v: View) => save(`views_1_${v.viewpoint}`, v.png));
const { viewPrompts } = await post('/api/p1/extract', { description });
const { questionGraphs } = await post('/api/p1/decompose', { viewPrompts });
const { answers } = await post('/api/p1/answer', { views, questionGraphs });
const { scores } = await post('/api/p1/score', { questionGraphs, answers });
console.log(scores.map((s: any) => `${s.viewpoint}=${s.score.toFixed(2)}`).join(' '));
const { metaPrompts } = await post('/api/p1/meta', { viewPrompts, scores, questionGraphs });
const { optimizedPrompts } = metaPrompts.length ? await post('/api/p1/optimize', { metaPrompts }) : { optimizedPrompts: [] };
writeFileSync(`${out}/p1.json`, JSON.stringify({ viewPrompts, questionGraphs, answers, scores, metaPrompts, optimizedPrompts }, null, 2));

// Process 2: mask a disc in the middle of front and right views.
const mask = new PNG({ width: TILE, height: TILE });
for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
  const i = (y * TILE + x) * 4; const on = (x - 256) ** 2 + (y - 300) ** 2 < 70 ** 2 ? 255 : 0;
  mask.data[i] = mask.data[i + 1] = mask.data[i + 2] = on; mask.data[i + 3] = 255;
}
const m = pngToDataUrl(PNG.sync.write(mask));
const r = await post('/api/p2/refine', { views, selectedViews: ['front', 'right'], masks: { front: m, right: m }, inpaintPrompt: 'make the star logo larger and bright orange', settings: { strength: 0.9, steps: 1, feather: 4 } });
save('image_grid', r.imageGrid); save('grid_mask', r.gridMask); save('edited_grid', r.editedGrid);
r.views2.forEach((v: View) => save(`views_2_${v.viewpoint}`, v.png));

const { object3d } = await post('/api/p3/reconstruct', { views: r.views2 });
writeFileSync(`${out}/object3d.json`, JSON.stringify(object3d, null, 2));
console.log(`object3d: ${object3d.name}, ${object3d.primitives.length} primitives`);
