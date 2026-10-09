// HTTP API. Each route is one model step of the design; tool steps run in shared/tools.js.
import express from 'express';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { vectorizeProduct, generateScene, expandSpec, modifyScene, inpaintRegion, extractLayers } from './models.js';
import { listDesigns, addDesign } from './store.js';
import { sanitizeSvg } from './svg.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.use(express.json({ limit: '60mb' }));
app.use(express.static(path.join(root, 'public')));
app.use('/shared', express.static(path.join(root, 'shared')));

/** Write a data-URL image to a fresh temp dir so the model can read it. */
async function withImageFile(dataUrl, fn) {
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/s.exec(dataUrl || '');
  if (!m) throw new Error('expected a PNG/JPEG/WebP/GIF data URL');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'systemx-'));
  const file = path.join(dir, `image.${m[1] === 'jpeg' ? 'jpg' : m[1]}`);
  await writeFile(file, Buffer.from(m[2], 'base64'));
  try {
    return await fn(file, dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function validLayout(layout) {
  const ok = layout && layout.canvas && layout.canvas.width > 0 && layout.canvas.height > 0 && Array.isArray(layout.boxes);
  if (!ok) throw new Error('layout must have canvas {width,height} and boxes[]');
  return layout;
}

const route = (fn) => async (req, res) => {
  const started = Date.now();
  try {
    const result = await fn(req.body || {});
    console.log(`${req.method} ${req.path} ok ${Date.now() - started}ms`);
    res.json(result);
  } catch (e) {
    console.error(`${req.method} ${req.path} failed:`, e.message);
    res.status(500).json({ error: e.message });
  }
};

// P1 model_2 modify: r3_1 → r3_2
app.post('/api/p1/proxy', route(async ({ reference, width, height }) => {
  const svg = await withImageFile(reference, (file, cwd) => vectorizeProduct({ file, cwd, width, height }));
  return { svg };
}));

// P2/P3/P4 model_1 expand → r9
app.post('/api/expand', route(async (body) => {
  if (!['generate', 'edit', 'refine'].includes(body.mode)) throw new Error('mode must be generate, edit, or refine');
  if (body.mode === 'refine' && !String(body.instruction || '').trim()) throw new Error('refine needs an instruction');
  if (body.mode !== 'refine' && !String(body.subject || '').trim()) throw new Error('a subject brief is required');
  return { spec: await expandSpec(body) };
}));

// P2 model_2 generate: r10 + r8* + r7 → r11_1
app.post('/api/p2/generate', route(async ({ prompt, placements, layout }) => {
  return { svg: await generateScene({ prompt: String(prompt || ''), placements: placements || [], layout: validLayout(layout) }) };
}));

// P3/P4 model_3 modify: scene + prompt (+ settings) → modified scene
app.post('/api/modify', route(async ({ prompt, settings, layout, scene }) => {
  validLayout(layout);
  if (typeof scene === 'string' && scene.trim().startsWith('<')) {
    const sceneSvg = sanitizeSvg(scene, layout.canvas);
    return { svg: await modifyScene({ prompt, settings, layout, sceneSvg }) };
  }
  const svg = await withImageFile(scene, (file, cwd) => modifyScene({ prompt, settings, layout, sceneFile: file, cwd }));
  return { svg };
}));

// P5 model_4 modify: r11_2 + r22 + r23 → r11_3
app.post('/api/inpaint', route(async ({ scene, region, instruction, layout }) => {
  validLayout(layout);
  if (!region || !(region.w > 4 && region.h > 4)) throw new Error('select a region first');
  if (!String(instruction || '').trim()) throw new Error('describe what to paint in the region');
  return { svg: await inpaintRegion({ sceneSvg: scene, region, instruction, layout }) };
}));

// model_5 extract: scene → layers (r12 / r17)
app.post('/api/layers', route(async ({ scene, layout }) => {
  return { layers: await extractLayers({ sceneSvg: scene, layout: validLayout(layout) }) };
}));

// r14* gallery
app.get('/api/designs', route(async () => ({ designs: await listDesigns() })));
app.post('/api/designs', route(async (record) => ({ design: await addDesign(record) })));

const port = Number(process.env.PORT || 5173);
app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
