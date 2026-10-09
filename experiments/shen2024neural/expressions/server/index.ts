import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { callModel } from './model.js';
import { PROMPTS } from './prompts.js';
import { extractJson, extractSvg, validateDepths, validateSegments } from './validate.js';

const app = express();
app.use(express.json({ limit: '20mb' }));

type Handler = (body: any) => Promise<unknown>;

/** Run a model call that must return SVG; retry once if validation fails. */
async function svgCall(role: string, system: string, user: string): Promise<{ svg: string }> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel({ role, system, user });
    try {
      return { svg: extractSvg(text) };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

async function jsonCall<T>(role: string, system: string, user: string, check: (o: any) => T): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel({ role, system, user });
    try {
      return check(extractJson(text));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

const req = (v: unknown, name: string): string => {
  if (typeof v !== 'string' || !v.trim()) throw Object.assign(new Error(`missing ${name}`), { status: 400 });
  return v;
};

const ops: Record<string, Handler> = {
  // P2  (text_prompt_1) -> [model_1 generate]~ -> (text_image_1)
  generate: async (b) => svgCall('model_1', PROMPTS.model_1_generate, `Prompt: ${req(b.prompt, 'prompt')}`),

  // P3/P4  (canvas_render_1|view_render_1) + (prompt) -> [model_2 generate]~ -> (sketch_image_1|view_image_1)
  sketch2image: async (b) =>
    svgCall('model_2', PROMPTS.model_2_sketch,
      `Prompt: ${req(b.prompt, 'prompt')}\n\nCONDITION image (SVG):\n${req(b.condition, 'condition')}`),

  // P5  (overlay_render_1) + (background_render_1) + (reference_prompt_1) -> [model_2 generate]~ -> (referenced_image_1)
  reference: async (b) =>
    svgCall('model_2', PROMPTS.model_2_reference,
      `Prompt: ${req(b.prompt, 'prompt')}\n\nOVERLAY sketch (SVG):\n${req(b.overlay, 'overlay')}\n\nBACKGROUND render (SVG):\n${req(b.background, 'background')}`),

  // P7/P8/P9  [model_3 extract] -> (image_segments)*
  segment: async (b) => {
    const boxes = b.boxes as { x: number; y: number; w: number; h: number }[];
    const elements = b.elements as unknown[];
    if (!Array.isArray(boxes) || !boxes.length) throw Object.assign(new Error('missing boxes'), { status: 400 });
    const user = `PROMPT BOXES (x,y,w,h in image coordinates):\n${boxes
      .map((bx, i) => `box ${i}: ${bx.x.toFixed(0)},${bx.y.toFixed(0)},${bx.w.toFixed(0)},${bx.h.toFixed(0)}`)
      .join('\n')}\n\nELEMENTS:\n${JSON.stringify(elements)}\n\nSVG:\n${req(b.svg, 'svg')}`;
    const segments = await jsonCall('model_3', PROMPTS.model_3_segment, user, (o) =>
      validateSegments(o, boxes.length, Array.isArray(elements) ? elements.length : 0));
    return { segments };
  },

  // P10  (text_image_1) + (inpaint_mask_1) -> [model_1 modify]~ -> (text_image_2)
  inpaint: async (b) => {
    const m = b.mask;
    return svgCall('model_1', PROMPTS.model_1_inpaint,
      `MASK rectangle (x,y,width,height in image coordinates): ${m.x.toFixed(0)},${m.y.toFixed(0)},${m.w.toFixed(0)},${m.h.toFixed(0)}\n\nIMAGE (SVG):\n${req(b.svg, 'svg')}`);
  },

  // P11  (text_image_1) -> [model_4 expand]~ -> (text_image_3)
  outpaint: async (b) => svgCall('model_4', PROMPTS.model_4_expand, `IMAGE (SVG):\n${req(b.svg, 'svg')}`),

  // P12  (text_image_1) -> [model_2 modify]~ -> (text_image_4)
  variation: async (b) => svgCall('model_2', PROMPTS.model_2_variation, `IMAGE (SVG):\n${req(b.svg, 'svg')}`),

  // P13  (text_image_1) + (style_prompt_1) -> [model_1 modify]~ -> (text_image_5)
  restyle: async (b) =>
    svgCall('model_1', PROMPTS.model_1_restyle, `STYLE: ${req(b.style, 'style')}\n\nIMAGE (SVG):\n${req(b.svg, 'svg')}`),

  // P14  (text_image_1) -> [model_7 translate]~ -> (converted_sketch_1)
  tosketch: async (b) => svgCall('model_7', PROMPTS.model_7_sketch, `IMAGE (SVG):\n${req(b.svg, 'svg')}`),

  // P15  (text_image_1) -> [model_8 extract] -> (contour_sketch_1)
  contours: async (b) => svgCall('model_8', PROMPTS.model_8_contours, `IMAGE (SVG):\n${req(b.svg, 'svg')}`),

  // P16  (scene_3) + (semantic_map_1) -> [model_6 generate]~ -> (semantic_image_1)
  semantic: async (b) => {
    const regions = b.regions as { label: string; path: string }[];
    if (!Array.isArray(regions) || !regions.length) throw Object.assign(new Error('missing regions'), { status: 400 });
    const user = `SEMANTIC MAP regions (label: SVG path in 512x512):\n${regions
      .map((r) => `- ${r.label}: ${r.path}`)
      .join('\n')}${b.context ? `\n\nCurrent scene view for context (SVG):\n${b.context}` : ''}`;
    return svgCall('model_6', PROMPTS.model_6_semantic, user);
  },

  // P17  (text_image_1) + (layer_count_1) -> [model_5 extract] -> (depth_map_1)
  depth: async (b) => {
    const elements = b.elements as unknown[];
    const depths = await jsonCall('model_5', PROMPTS.model_5_depth,
      `ELEMENTS:\n${JSON.stringify(elements)}\n\nSVG:\n${req(b.svg, 'svg')}`,
      (o) => validateDepths(o, Array.isArray(elements) ? elements.length : 0));
    return { depths };
  },

  // P18  (scene_3) + (sky_prompt_1) -> [model_9 generate]~ -> (sky_texture_1)
  sky: async (b) => svgCall('model_9', PROMPTS.model_9_sky, `Sky description: ${req(b.prompt, 'prompt')}`),
};

app.post('/api/model/:op', async (r, res) => {
  const op = ops[r.params.op];
  if (!op) return res.status(404).json({ error: `unknown operation ${r.params.op}` });
  try {
    res.json(await op(r.body ?? {}));
  } catch (e: any) {
    console.error(`[api] ${r.params.op}:`, e?.message);
    res.status(e?.status ?? 500).json({ error: e?.message ?? String(e) });
  }
});

app.get('/api/health', (_r, res) => res.json({ ok: true }));

const dist = join(process.cwd(), 'dist');
if (process.env.NODE_ENV === 'production' && existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_r, res) => res.sendFile(join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT || 8787);
app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
