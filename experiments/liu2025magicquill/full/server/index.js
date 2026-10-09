// HTTP API. Each route is one transformation (or a short chain) from design.json.
import express from 'express';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeRGB, dataUrlToBuffer, bufferToDataUrl, encodePng } from './raster.js';
import { normalizeStrokes, normalizeSettings, buildEditConditions, buildSubtractConditions } from './pipeline.js';
import { predictPrompt, extractEdges, editImage, validatePrompt } from './models.js';

const app = express();
app.use(express.json({ limit: '25mb' }));
app.use(express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')));

// Conditions store: same identifier + version is carried forward, not recomputed (process 2 reuses them).
const store = new Map();
const TTL = 60 * 60 * 1000;
setInterval(() => { const now = Date.now(); for (const [k, v] of store) if (now - v.at > TTL) store.delete(k); }, 60_000).unref();

const route = (fn) => async (req, res) => {
  try { res.json(await fn(req.body || {})); }
  catch (e) { console.error(e); res.status(400).json({ error: e.message || String(e) }); }
};

async function loadImage(dataUrl) {
  const image = await decodeRGB(dataUrlToBuffer(dataUrl));
  const imagePng = await encodePng(image.data, image.width, image.height, 3);
  return { image, imagePng };
}

// Process 1 — [model_1 generate]~ : image + brush_strokes + edit_settings -> prompt
app.post('/api/p1/prompt', route(async ({ image: url, strokes }) => {
  const { image, imagePng } = await loadImage(url);
  const s = normalizeStrokes(strokes, image.width, image.height);
  if (!s.some((x) => x.type !== 'subtract')) throw new Error('draw at least one add or color stroke');
  return { prompt: await predictPrompt({ imagePng, width: image.width, height: image.height, strokes: s }) };
}));

// Process 1 — [model_2 extract] then [tool translate] : -> edges, edge_condition, color_condition, mask
app.post('/api/p1/conditions', route(async ({ image: url, strokes, settings }) => {
  const { image, imagePng } = await loadImage(url);
  const s = normalizeStrokes(strokes, image.width, image.height);
  const st = normalizeSettings(settings);
  const edges = await extractEdges({ imagePng, width: image.width, height: image.height, threshold: st.edgeThreshold });
  const cond = await buildEditConditions({ image, strokes: s, settings: st, edges });
  return save('edit', image, imagePng, st, cond, edges);
}));

// Process 3 — [model_2 extract] then [tool translate] : -> edges, subtract_* conditions
app.post('/api/p3/conditions', route(async ({ image: url, strokes, settings }) => {
  const { image, imagePng } = await loadImage(url);
  const s = normalizeStrokes(strokes, image.width, image.height, new Set(['subtract']));
  if (!s.length) throw new Error('draw at least one subtract stroke');
  const st = normalizeSettings(settings);
  const edges = await extractEdges({ imagePng, width: image.width, height: image.height, threshold: st.edgeThreshold });
  const cond = await buildSubtractConditions({ image, strokes: s, settings: st, edges });
  return save('subtract', image, imagePng, st, cond, edges);
}));

// Processes 1, 2, 3 — [model_3 modify]~ : image + settings + (prompt) + conditions -> image_2 / refined_image / subtracted_image
app.post('/api/generate', route(async ({ conditionsId, prompt }) => {
  const entry = store.get(conditionsId);
  if (!entry) throw new Error('conditions expired; press Generate again');
  entry.at = Date.now();
  const p = entry.mode === 'edit' ? validatePrompt(prompt) : null;
  const png = await editImage({ image: entry.image, imagePng: entry.imagePng, cond: entry.cond, prompt: p, settings: entry.settings, mode: entry.mode });
  return { image: bufferToDataUrl(png), prompt: p };
}));

async function save(mode, image, imagePng, settings, cond, edges) {
  const id = randomUUID();
  store.set(id, { mode, image, imagePng, settings, cond, at: Date.now() });
  return {
    conditionsId: id,
    edges: bufferToDataUrl(await encodePng(edges, image.width, image.height, 1)),
    edgeCondition: bufferToDataUrl(cond.png.edgeCondition),
    colorCondition: bufferToDataUrl(cond.png.colorCondition),
    mask: bufferToDataUrl(cond.png.mask),
  };
}

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`System X running at http://localhost:${port}`));
