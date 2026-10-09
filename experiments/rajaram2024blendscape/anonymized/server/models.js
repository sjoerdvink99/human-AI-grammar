// Model roles from the design. Each has its own system prompt and typed input/output:
//   model_1  expand    — language model that expands briefs into a scene spec (r9)
//   model_2  modify / generate — SVG "image model" (product proxies r3_2, scenes r11_1)
//   model_3  modify    — SVG image editor (r15_1→r15_2, r11_1→r11_2)
//   model_4  modify    — region inpainting (r11_2→r11_3)
//   model_5  extract   — segmentation of a scene into depth layers (r12, r17); non-generative
import { callModel } from './model.js';
import { sanitizeSvg, splitElements, buildLayers, applyRegionPatch } from './svg.js';

const SVG_SCHEMA = {
  type: 'object',
  properties: { svg: { type: 'string', description: 'A complete <svg> document' } },
  required: ['svg'],
};

// ---------- model_2 modify (P1): r3_1 product reference image → r3_2 vector proxy ----------
const MODEL_2_SYSTEM = `You are an image model that draws in SVG. You only output SVG documents.
Your drawings are clean, flat vector illustrations: solid shapes, simple gradients, no text unless asked, no external resources, no scripts.`;

export async function vectorizeProduct({ file, cwd, width, height }) {
  const prompt = `The image file shows one product on a white background.
Redraw it as a simplified flat vector stand-in: keep its silhouette, proportions, and main colours.
Use viewBox="0 0 ${width} ${height}" so it lines up with the original pixel size, and a transparent background (no full-canvas rectangle).
Return JSON {"svg": "<svg …>…</svg>"}.`;
  const out = await callModel({ system: MODEL_2_SYSTEM, prompt, schema: SVG_SCHEMA, files: [file], cwd });
  return sanitizeSvg(out.svg, { width, height });
}

// ---------- model_2 generate (P2): r10 + r8* + r7 → r11_1 ----------
export async function generateScene({ prompt, placements, layout }) {
  const { width, height } = layout.canvas;
  const boxes = layout.boxes.map((b, i) => `  product ${i + 1}: x=${Math.round(b.x)} y=${Math.round(b.y)} w=${Math.round(b.w)} h=${Math.round(b.h)}`).join('\n');
  const userPrompt = `${prompt}

Canvas: ${width}×${height} pixels. Use viewBox="0 0 ${width} ${height}".
The product photos will be composited on top of the scene later, in these reserved boxes:
${boxes || '  (no products)'}
Placement guides (the vector stand-ins of the products, already positioned on the canvas, for reference only):
${placements.join('\n') || '(none)'}

Rules:
- Do NOT draw the products themselves. Draw the surfaces, supports, and contact shadows they will rest on, so they will look grounded in those boxes.
- Fill the whole canvas with the background (start with a full-canvas rect or gradient).
- Build the scene from separate top-level groups (<g id="…">) for distinct things: sky/backdrop, floor or table, props, lighting effects, foreground elements. Keep elements that should appear in front of the products in their own groups.
- Keep foreground elements out of the reserved boxes unless they should partly cover the products.
Return JSON {"svg": "<svg …>…</svg>"}.`;
  const out = await callModel({ system: MODEL_2_SYSTEM, prompt: userPrompt, schema: SVG_SCHEMA });
  return sanitizeSvg(out.svg, layout.canvas);
}

// ---------- model_1 expand (P2, P3, P4): briefs + settings → r9 scene spec ----------
const MODEL_1_SYSTEM = `You are an art director. You expand short briefs into a precise, concrete scene specification for an illustrator.
Be specific about materials, colours (hex), lighting direction, and composition. Keep each field concise.`;

export const SPEC_SCHEMA = {
  type: 'object',
  properties: {
    scene: { type: 'string', description: 'one-paragraph description of the scene' },
    background: { type: 'string' },
    lighting: { type: 'string' },
    palette: { type: 'array', items: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' }, minItems: 2, maxItems: 8 },
    props: { type: 'array', items: { type: 'string' }, maxItems: 10 },
    composition: { type: 'string' },
    avoid: { type: 'array', items: { type: 'string' }, maxItems: 10 },
  },
  required: ['scene', 'background', 'lighting', 'palette', 'props', 'composition', 'avoid'],
};

export async function expandSpec({ mode, subject, style, settings, instruction, editSettings, layout }) {
  const layoutText = layout
    ? `Canvas ${layout.canvas.width}×${layout.canvas.height}; product boxes: ${layout.boxes.map((b) => `[${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.w)},${Math.round(b.h)}]`).join(' ') || 'none'}`
    : '';
  let prompt;
  if (mode === 'refine') {
    prompt = `An existing product scene must be changed.
Change request: ${instruction}
Edit settings: strength=${editSettings.strength}; keep unchanged: ${(editSettings.keep || []).join(', ') || 'nothing in particular'}.
${layoutText}
Write the specification of the scene AFTER the change. List what must not change under "avoid".`;
  } else {
    prompt = `Subject brief: ${subject}
Style brief: ${style}
Settings: aspect ${settings.aspect}; palette hint ${(settings.palette || []).join(' ') || 'none'}; lighting ${settings.lighting}; mood ${settings.mood || 'unspecified'}${mode === 'edit' ? `; edit strength ${settings.strength}` : ''}.
${layoutText}
${mode === 'edit' ? 'The scene is an existing image that will be edited to match this specification; products are placed in the boxes afterwards.' : 'The scene is a backdrop for product photos that are placed in the boxes afterwards; do not describe the products themselves.'}`;
  }
  const spec = await callModel({ system: MODEL_1_SYSTEM, prompt, schema: SPEC_SCHEMA });
  return validateSpec(spec);
}

export function validateSpec(spec) {
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  const arr = (v) => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
  const out = {
    scene: str(spec.scene),
    background: str(spec.background),
    lighting: str(spec.lighting),
    palette: arr(spec.palette).filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 8),
    props: arr(spec.props).slice(0, 10),
    composition: str(spec.composition),
    avoid: arr(spec.avoid).slice(0, 10),
  };
  if (!out.scene) throw new Error('scene spec is missing the scene description');
  return out;
}

// ---------- model_3 modify (P3, P4): scene + prompt + settings → modified scene ----------
const MODEL_3_SYSTEM = `You are an image editing model that works in SVG. Given an existing scene and an edit prompt, you return the edited scene as a complete SVG document.
Respect the edit strength: low = keep composition and most shapes, adjust colours and details; medium = restyle while keeping the layout; high = repaint freely while keeping the reserved product areas usable.
No scripts, no external resources, no text unless asked.`;

export async function modifyScene({ prompt, settings, layout, sceneSvg, sceneFile, cwd }) {
  const { width, height } = layout.canvas;
  const boxes = layout.boxes.map((b, i) => `  product ${i + 1}: x=${Math.round(b.x)} y=${Math.round(b.y)} w=${Math.round(b.w)} h=${Math.round(b.h)}`).join('\n');
  const source = sceneSvg
    ? `Current scene SVG:\n${sceneSvg}`
    : `The current scene is the raster image in the attached file. Recreate it in SVG (same composition, colours, and main shapes) and apply the edit at the same time.`;
  const userPrompt = `${source}

Edit prompt:
${prompt}

Edit settings: ${JSON.stringify(settings)}
Canvas: ${width}×${height}; use viewBox="0 0 ${width} ${height}" and fill the whole canvas.
Product photos will be composited later in these boxes; do not draw the products, but keep surfaces and shadows under them:
${boxes || '  (no products)'}
Use separate top-level groups (<g id="…">) for distinct scene parts, with foreground parts in their own groups.
Return JSON {"svg": "<svg …>…</svg>"}.`;
  const out = await callModel({
    system: MODEL_3_SYSTEM,
    prompt: userPrompt,
    schema: SVG_SCHEMA,
    files: sceneFile ? [sceneFile] : [],
    cwd,
  });
  return sanitizeSvg(out.svg, layout.canvas);
}

// ---------- model_4 modify (P5): scene + region + instruction → scene with region repainted ----------
const MODEL_4_SYSTEM = `You are an inpainting model that works in SVG. You repaint only a rectangular region of a scene.
You return an SVG patch whose content fully covers the region and blends with its surroundings at the edges. No scripts, no external resources.`;

export async function inpaintRegion({ sceneSvg, region, instruction, layout }) {
  const { width, height } = layout.canvas;
  const prompt = `Scene SVG:
${sceneSvg}

Region to repaint (canvas coordinates): x=${Math.round(region.x)} y=${Math.round(region.y)} width=${Math.round(region.w)} height=${Math.round(region.h)}.
Instruction for the region: ${instruction}

Return a patch SVG with viewBox="0 0 ${width} ${height}" (same coordinates as the scene) that paints the whole region, starting with whatever background belongs there, then the requested content.
Anything you draw outside the region will be clipped away.
Return JSON {"svg": "<svg …>…</svg>"}.`;
  const out = await callModel({ system: MODEL_4_SYSTEM, prompt, schema: SVG_SCHEMA });
  return applyRegionPatch(sceneSvg, out.svg, region, layout.canvas);
}

// ---------- model_5 extract (P2–P5): scene → depth layers ----------
const MODEL_5_SYSTEM = `You are a scene segmentation model. You group the elements of a vector scene into named layers and label each layer as background (behind the products) or foreground (in front of the products).
You only classify; you never invent elements.`;

const LAYER_SCHEMA = {
  type: 'object',
  properties: {
    layers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          depth: { type: 'string', enum: ['background', 'foreground'] },
          elements: { type: 'array', items: { type: 'integer' } },
        },
        required: ['name', 'depth', 'elements'],
      },
    },
  },
  required: ['layers'],
};

export async function extractLayers({ sceneSvg, layout }) {
  const { elements } = splitElements(sceneSvg);
  if (elements.length === 1) return buildLayers(sceneSvg, [{ name: 'scene', depth: 'background', elements: [0] }]);
  const boxes = layout.boxes.map((b) => `[${Math.round(b.x)},${Math.round(b.y)},${Math.round(b.w)},${Math.round(b.h)}]`).join(' ');
  const prompt = `Canvas ${layout.canvas.width}×${layout.canvas.height}. Product boxes (x,y,w,h): ${boxes || 'none'}.
Top-level scene elements, in painting order (index, tag, attributes, child count):
${elements.map((e) => `${e.index}: <${e.summary.tag}> ${JSON.stringify(e.summary.attrs)} children=${e.summary.children}`).join('\n')}

Group every index into one of a few named layers (for example backdrop, floor, props, light, foreground plants).
Mark as foreground only elements that should overlap and partly cover the products (things in front of them). Surfaces, shadows, and backdrops are background.
Each index exactly once. Return JSON {"layers": [{"name", "depth", "elements": [indices]}]}.`;
  const out = await callModel({ system: MODEL_5_SYSTEM, prompt, schema: LAYER_SCHEMA });
  return buildLayers(sceneSvg, Array.isArray(out.layers) ? out.layers : []);
}
