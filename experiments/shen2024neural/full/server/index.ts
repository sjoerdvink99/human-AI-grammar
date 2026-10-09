// Backend: one route per model transformation in the design, plus project persistence.
import express from 'express';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { callModel, resultJson, type ModelImage } from './provider';
import { prompts } from './prompts';
import { validSvg } from './svg';

const app = express();
app.use(express.json({ limit: '80mb' }));

const DATA = path.resolve('data');
const PROJECT = path.join(DATA, 'project.json');

type Handler = (body: any) => Promise<unknown>;
function route(p: string, h: Handler) {
  app.post(p, async (req, res) => {
    try {
      res.json(await h(req.body));
    } catch (e: any) {
      console.error(`[${p}]`, e?.message ?? e);
      res.status(500).json({ error: String(e?.message ?? e) });
    }
  });
}

function req<T>(v: T | undefined | null, name: string): T {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) throw new Error(`missing ${name}`);
  return v;
}
const dims = (b: any, dw = 1024, dh = 768) => ({
  w: Math.round(Math.min(2048, Math.max(64, Number(b.width) || dw))),
  h: Math.round(Math.min(2048, Math.max(64, Number(b.height) || dh))),
});

/** Generative SVG step with one automatic retry when the output fails validation. */
async function svgStep(role: string, system: string, prompt: string, w: number, h: number, images?: ModelImage[]) {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await callModel({
      role,
      system,
      prompt: attempt ? prompt + '\n\nIMPORTANT: your previous answer was not a valid SVG document. Reply with only the SVG.' : prompt,
      images,
    });
    try {
      return { svg: validSvg(r.text, w, h), costUsd: r.costUsd, durationMs: r.durationMs };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

// P2 — [model_1 generate]~ : text_prompt -> text_image
route('/api/generate/text', async (b) => {
  const { w, h } = dims(b);
  const prompt = req<string>(b.prompt, 'text_prompt');
  return svgStep('model_1', prompts.textToImage(w, h), `Text description (text_prompt):\n${prompt}`, w, h);
});

// P3 / P4 — [model_2 generate]~ : canvas_render|view_render + prompt -> sketch_image|view_image
route('/api/generate/sketch', async (b) => {
  const { w, h } = dims(b);
  const prompt = req<string>(b.prompt, 'prompt');
  const render = req<string>(b.render, 'render');
  const what = b.mode === 'view' ? 'view_render: the full 3D scene rendered from the chosen camera' : 'canvas_render: the drawn content of the selected canvas';
  return svgStep(
    'model_2',
    prompts.sketchToImage(w, h),
    `Text prompt:\n${prompt}\n\nStroke geometry in image pixel coordinates (SVG path data, ${w}×${h}):\n${String(b.strokes ?? '(none)').slice(0, 30000)}`,
    w,
    h,
    [{ name: 'render.png', dataUrl: render, caption: what }],
  );
});

// P5 — [model_2 generate]~ : overlay_render + background_render + reference_prompt -> referenced_image
route('/api/generate/reference', async (b) => {
  const { w, h } = dims(b);
  const prompt = req<string>(b.prompt, 'reference_prompt');
  return svgStep(
    'model_2',
    prompts.referenceToImage(w, h),
    `Text prompt (reference_prompt):\n${prompt}\n\nOverlay sketch stroke geometry in image pixel coordinates (${w}×${h}):\n${String(b.strokes ?? '(none)').slice(0, 30000)}`,
    w,
    h,
    [
      { name: 'overlay_render.png', dataUrl: req(b.overlay, 'overlay_render'), caption: 'overlay_render: the NEW sketch to follow' },
      { name: 'background_render.png', dataUrl: req(b.background, 'background_render'), caption: 'background_render: the existing scene behind the new sketch (style reference)' },
    ],
  );
});

// P10 — [model_1 modify]~ : text_image + inpaint_mask -> patch (composited by the client into text_image_2)
route('/api/inpaint', async (b) => {
  const { w, h } = dims(b);
  const svg = req<string>(b.svg, 'text_image');
  const poly = req<number[][]>(b.polygon, 'inpaint_mask');
  const pts = poly.map(([x, y]) => `${Math.round(x)},${Math.round(y)}`).join(' ');
  return svgStep(
    'model_1',
    prompts.inpaint(w, h),
    `Mask polygon (image pixels): ${pts}\nMask bounding box: ${JSON.stringify(b.bbox)}\n\nOriginal image SVG:\n${svg}`,
    w,
    h,
    b.maskPng ? [{ name: 'inpaint_mask.png', dataUrl: b.maskPng, caption: 'binary mask: white = area to fill' }] : undefined,
  );
});

// P11 — [model_4 expand]~ : text_image -> text_image_3 (client composites original in centre)
route('/api/outpaint', async (b) => {
  const iw = Number(b.width) || 1024;
  const ih = Number(b.height) || 768;
  const f = Math.min(2, Math.max(1.1, Number(b.factor) || 1.5));
  const w = Math.round(Math.min(2048, iw * f));
  const h = Math.round(Math.min(2048, ih * f));
  const ox = Math.round((w - iw) / 2);
  const oy = Math.round((h - ih) / 2);
  const r = await svgStep('model_4', prompts.outpaint(w, h, ox, oy, iw, ih), `Original image SVG (${iw}×${ih}):\n${req(b.svg, 'text_image')}`, w, h);
  return { ...r, width: w, height: h, offsetX: ox, offsetY: oy };
});

// P12 — [model_2 modify]~ : text_image -> text_image_4
route('/api/variation', async (b) => {
  const { w, h } = dims(b);
  return svgStep('model_2', prompts.variation(w, h), `Source image SVG:\n${req(b.svg, 'text_image')}`, w, h);
});

// P13 — [model_1 modify]~ : text_image + style_prompt -> text_image_5
route('/api/style', async (b) => {
  const { w, h } = dims(b);
  return svgStep('model_1', prompts.style(w, h), `Desired style (style_prompt):\n${req(b.style, 'style_prompt')}\n\nSource image SVG:\n${req(b.svg, 'text_image')}`, w, h);
});

// P14 — [model_7 translate]~ : text_image -> converted_sketch
route('/api/to-sketch', async (b) => {
  const { w, h } = dims(b);
  return svgStep('model_7', prompts.toSketch(w, h), `Source image SVG:\n${req(b.svg, 'text_image')}`, w, h);
});

// P15 — [model_8 extract] : text_image -> contour_sketch
route('/api/contours', async (b) => {
  const { w, h } = dims(b);
  return svgStep('model_8', prompts.contours(w, h), `Source image SVG:\n${req(b.svg, 'text_image')}`, w, h);
});

// P16 — [model_6 generate]~ : semantic_map -> semantic_image
route('/api/semantic', async (b) => {
  const { w, h } = dims(b);
  return svgStep(
    'model_6',
    prompts.semantic(w, h),
    `Legend (colour -> class):\n${req<string>(b.legend, 'legend')}\n\nCoarse label grid (rows top→bottom, each cell ≈ ${Math.round(w / (b.gridCols || 32))}px; '.' = unlabeled):\n${req<string>(b.grid, 'grid')}`,
    w,
    h,
    [{ name: 'semantic_map.png', dataUrl: req(b.mapPng, 'semantic_map'), caption: 'semantic_map: colour-coded label regions' }],
  );
});

// P7 / P8 / P9 — [model_3 extract] : image -> image_segments
const SEGMENT_SCHEMA = {
  type: 'object',
  properties: {
    segments: {
      type: 'array',
      items: {
        type: 'object',
        properties: { label: { type: 'string' }, ids: { type: 'array', items: { type: 'string' } } },
        required: ['label', 'ids'],
      },
    },
  },
  required: ['segments'],
};
route('/api/segment', async (b) => {
  const svg = req<string>(b.svg, 'image');
  const elements = req<{ id: string; tag: string; bbox: number[] }[]>(b.elements, 'elements');
  const r = await callModel({
    role: 'model_3',
    system: prompts.segment,
    prompt: `Elements (id tag [x y w h]):\n${elements.map((e) => `${e.id} ${e.tag} [${e.bbox.map(Math.round).join(' ')}]`).join('\n')}\n\nAnnotated SVG:\n${svg.slice(0, 120000)}`,
    jsonSchema: SEGMENT_SCHEMA,
  });
  const out = resultJson<{ segments: { label: string; ids: string[] }[] }>(r);
  // Validation: only known ids, each id at most once, unassigned ids become their own segment group.
  const known = new Set(elements.map((e) => e.id));
  const used = new Set<string>();
  const segments = (out.segments ?? [])
    .map((s) => ({ label: String(s.label || 'segment'), ids: (s.ids ?? []).filter((id) => known.has(id) && !used.has(id) && used.add(id)) }))
    .filter((s) => s.ids.length);
  const rest = elements.map((e) => e.id).filter((id) => !used.has(id));
  if (rest.length) segments.push({ label: 'other', ids: rest });
  return { segments };
});

// P17 — [model_5 extract] : text_image -> depth_map
const DEPTH_SCHEMA = {
  type: 'object',
  properties: {
    depths: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, depth: { type: 'number' } }, required: ['id', 'depth'] } },
  },
  required: ['depths'],
};
route('/api/depth', async (b) => {
  const svg = req<string>(b.svg, 'text_image');
  const elements = req<{ id: string; tag: string; bbox: number[] }[]>(b.elements, 'elements');
  const r = await callModel({
    role: 'model_5',
    system: prompts.depth,
    prompt: `Elements in drawing order (id tag [x y w h]):\n${elements.map((e) => `${e.id} ${e.tag} [${e.bbox.map(Math.round).join(' ')}]`).join('\n')}\n\nAnnotated SVG:\n${svg.slice(0, 120000)}`,
    jsonSchema: DEPTH_SCHEMA,
  });
  const out = resultJson<{ depths: { id: string; depth: number }[] }>(r);
  const map: Record<string, number> = {};
  for (const d of out.depths ?? []) if (typeof d.depth === 'number') map[d.id] = Math.min(1, Math.max(0, d.depth));
  // Validation: every element gets a depth (missing ones inherit the previous element's depth).
  let prev = 1;
  for (const e of elements) {
    if (map[e.id] === undefined) map[e.id] = prev;
    prev = map[e.id];
  }
  return { depths: map };
});

// P18 — [model_9 generate]~ : sky_prompt -> sky_texture
route('/api/sky', async (b) => {
  const w = 2048;
  const h = 1024;
  return svgStep('model_9', prompts.sky(w, h), `Surrounding environment (sky_prompt):\n${req(b.prompt, 'sky_prompt')}`, w, h);
});

// Persistence
app.get('/api/project', async (_req, res) => {
  try {
    res.type('json').send(await readFile(PROJECT, 'utf8'));
  } catch {
    res.json(null);
  }
});
app.put('/api/project', async (r, res) => {
  await mkdir(DATA, { recursive: true });
  await writeFile(PROJECT, JSON.stringify(r.body));
  res.json({ ok: true });
});

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.resolve('dist')));
}

const PORT = Number(process.env.PORT ?? 8787);
app.listen(PORT, () => console.log(`System X backend on http://localhost:${PORT}`));
