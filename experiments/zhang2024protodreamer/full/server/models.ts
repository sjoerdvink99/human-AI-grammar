// The three model roles of the design, each with its own prompt and output schema.
// model_1 = image-to-image generation, model_2 = inpainting, model_3 = point-based editing.
// Each prompt is built only from the representations in the state that precedes the step.
import { callModel } from './model.js';
import { annotateDrag, compositeMasked, dataUrlToBuffer, normalizeSvg, rasterize } from './svg.js';

const SVG_RULES = `Output rules for every SVG you write:
- A single standalone <svg> element with xmlns="http://www.w3.org/2000/svg" and the exact viewBox given.
- Vector shapes only (path, rect, ellipse, polygon, linearGradient, radialGradient, filter). No <image>, no <text>, no scripts, no external links.
- Aim for a polished industrial-design concept rendering: clean studio background, believable materials, soft shadows, highlights and gradients for volume.
- Keep it under about 25 KB.`;

const SVG_ONLY_SCHEMA = {
  type: 'object',
  properties: { svg: { type: 'string' }, description: { type: 'string' } },
  required: ['svg', 'description'],
};

async function withRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      console.warn('model output rejected, retrying:', (e as Error).message);
    }
  }
  throw last;
}

// ---------- model_1 generate: captured_image + styled_prompt -> initial_scheme ----------
export interface Model1Input {
  captured_image: string; // PNG data URL
  styled_prompt: string;
  width: number;
  height: number;
}

export async function model1Generate(input: Model1Input): Promise<{ initial_scheme: string; description: string }> {
  const { width, height } = input;
  return withRetry(async () => {
    const out = await callModel<{ svg: string; description: string }>({
      role: 'model_1',
      system: `You are an image-to-image concept generation model for industrial product design. You receive a photograph of a rough physical prototype built from colored craft materials, and a text prompt. You turn the prototype into a polished product concept rendering.
The photo is the structural conditioning: keep the silhouette, proportions, viewpoint, and the position and extent of every part. The craft material colors only mark parts; choose final product colors and materials from the prompt, unless it names them.
${SVG_RULES}`,
      prompt: `Photo of the physical prototype: {{dir}}/captured_image.png (read it first).
Canvas: viewBox="0 0 ${width} ${height}" (same pixel coordinates as the photo).
Prompt: ${input.styled_prompt}

Return JSON {"svg": "<svg ...>...</svg>", "description": "one sentence about the concept"}.`,
      images: [{ name: 'captured_image.png', png: dataUrlToBuffer(input.captured_image) }],
      schema: SVG_ONLY_SCHEMA,
    });
    return { initial_scheme: normalizeSvg(out.svg, width, height), description: out.description };
  });
}

// ---------- model_2 modify: scheme + masks + prompts (+ control weight) -> inpainted scheme ----------
export interface InpaintRegion {
  id: string; // e.g. "red" or "brush"
  prompt: string; // local prompt or local edit
  mask_png: string; // PNG data URL, opaque where to regenerate
  bbox: { x: number; y: number; w: number; h: number };
}

export interface Model2Input {
  base: string; // SVG of initial_scheme or scheme
  width: number;
  height: number;
  regions: InpaintRegion[];
  control_weight: number; // 0..1
}

export async function model2Modify(input: Model2Input): Promise<{ scheme: string; description: string }> {
  const { width, height, regions } = input;
  const w = Math.min(1, Math.max(0, input.control_weight));
  const strength =
    w < 0.45
      ? 'LOW: refine the existing content in the region; keep its shapes and colors and only nudge them toward the prompt.'
      : w < 0.75
        ? 'MEDIUM: clearly apply the prompt while keeping the rough shape of the region.'
        : 'HIGH: follow the prompt boldly; redesign the region freely within its mask.';
  const regionText = regions
    .map(
      (r) =>
        `- id "${r.id}": mask file {{dir}}/mask_${r.id}.png (white = regenerate), bounding box x=${r.bbox.x} y=${r.bbox.y} w=${r.bbox.w} h=${r.bbox.h}. Prompt: ${r.prompt}`,
    )
    .join('\n');
  const schema = {
    type: 'object',
    properties: {
      regions: {
        type: 'array',
        items: {
          type: 'object',
          properties: { id: { type: 'string' }, svg: { type: 'string' } },
          required: ['id', 'svg'],
        },
      },
      description: { type: 'string' },
    },
    required: ['regions', 'description'],
  };
  return withRetry(async () => {
    const out = await callModel<{ regions: { id: string; svg: string }[]; description: string }>({
      role: 'model_2',
      system: `You are a diffusion-style image inpainting model for industrial product design. You receive an image, one or more masks, and a prompt for each mask. For each mask you paint new content for that region only. Your output for a region is later clipped to its mask and laid over the original image, so everything outside the mask stays exactly as it is.
Paint each region so it blends with what surrounds it: same viewpoint, perspective, lighting direction and rendering style. Cover the whole mask (a little beyond its edges is fine) and leave the rest of your canvas empty (transparent, no background).
${SVG_RULES}`,
      prompt: `Image to inpaint: {{dir}}/base.png (read it, and read each mask file).
Canvas for every region SVG: viewBox="0 0 ${width} ${height}" (same pixel coordinates as the image).
Regions:
${regionText}
Conditioning strength ${w.toFixed(2)} — ${strength}

Return JSON {"regions": [{"id": "...", "svg": "<svg ...>...</svg>"}], "description": "one sentence"} with one entry for each region id.`,
      images: [
        { name: 'base.png', png: rasterize(input.base) },
        ...regions.map((r) => ({ name: `mask_${r.id}.png`, png: dataUrlToBuffer(r.mask_png) })),
      ],
      schema,
    });
    const layers = regions.map((r) => {
      const got = out.regions.find((o) => o.id === r.id) ?? out.regions[regions.indexOf(r)];
      if (!got) throw new Error(`no output for region ${r.id}`);
      return { svg: normalizeSvg(got.svg, width, height), maskPng: r.mask_png };
    });
    return { scheme: compositeMasked(input.base, width, height, layers), description: out.description };
  });
}

// ---------- model_3 modify: scheme + anchors + displacements -> adjusted_scheme ----------
export interface Model3Input {
  scheme: string;
  width: number;
  height: number;
  anchors: { x: number; y: number }[];
  displacements: { dx: number; dy: number }[];
}

export async function model3Modify(input: Model3Input): Promise<{ adjusted_scheme: string; description: string }> {
  const { width, height, anchors, displacements } = input;
  const moves = anchors
    .map((a, i) => {
      const d = displacements[i] ?? { dx: 0, dy: 0 };
      return `${i + 1}. point (${Math.round(a.x)}, ${Math.round(a.y)}) -> (${Math.round(a.x + d.dx)}, ${Math.round(a.y + d.dy)})`;
    })
    .join('\n');
  return withRetry(async () => {
    const out = await callModel<{ svg: string; description: string }>({
      role: 'model_3',
      system: `You are a point-based (drag-style) image editing model for industrial product design. The designer has placed anchor points on parts of a product concept image and dragged each one to a target position. Redraw the whole image so that the content under each anchor point ends up at its target: move, stretch, shrink or reshape that component accordingly, keep it attached to its neighbors, and keep everything that is not affected unchanged (same colors, materials, style, background and viewpoint).
${SVG_RULES}`,
      prompt: `Current image: {{dir}}/scheme.png. The same image with numbered anchor points and arrows: {{dir}}/annotated.png. Read both.
Canvas: viewBox="0 0 ${width} ${height}" (same pixel coordinates).
Point moves (anchor -> target):
${moves}

Return JSON {"svg": "<svg ...>...</svg>", "description": "one sentence on what changed"}. Do not draw the anchors or arrows.`,
      images: [
        { name: 'scheme.png', png: rasterize(input.scheme) },
        { name: 'annotated.png', png: rasterize(annotateDrag(input.scheme, width, height, anchors, displacements)) },
      ],
      schema: SVG_ONLY_SCHEMA,
    });
    return { adjusted_scheme: normalizeSvg(out.svg, width, height), description: out.description };
  });
}
