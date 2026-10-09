// One prompt per model operation in the design. Each operation declares how its prompt is built
// from the representations in the preceding state, and how its output is parsed and validated.
import type { Rect, Segment, SpatialLabel } from '../shared/types';
import { ensureNamespaces, extractSvg, sanitizeSvg, svgIds, svgSize, validateSvg } from '../shared/svg';
import type { ModelRequest } from './model';

export class OutputError extends Error {}

const SVG_RULES = (w: number, h: number) => `SVG RULES
- Output exactly one standalone <svg> element with xmlns="http://www.w3.org/2000/svg", viewBox="0 0 ${w} ${h}", width="${w}", height="${h}".
- Vector shapes only: rect, circle, ellipse, path, polygon, polyline, line, g, text, defs, linearGradient, radialGradient, clipPath, filter (feGaussianBlur only).
- No <script>, <foreignObject>, <image>, external references, CSS, or animation.
- Give every visible shape or group a unique id and a data-label attribute naming what it depicts (e.g. id="sky" data-label="sky"). Group the parts of one thing in <g id="…" data-label="…">.
- Paint back-to-front. Keep it under about 70 elements and 14 KB.
- Make it a finished illustration: considered palette, gradients for light and depth, layered shapes.
- Reply with the SVG only: no prose, no markdown fences.`;

const JSON_RULES = 'Reply with a single JSON object only: no prose, no markdown fences.';

/** Remove embedded raster/texture payloads so model inputs stay small. */
export function compactForModel(svg: string): string {
  return svg.replace(/href="data:[^"]*"/g, 'href="#omitted"').replace(/\s+/g, ' ');
}

function inner(svg: string): string {
  return svg.replace(/^[\s\S]*?<svg\b[^>]*>/i, '').replace(/<\/svg>\s*$/i, '');
}

function viewBoxOf(svg: string): string {
  const m = svg.match(/viewBox\s*=\s*["']([^"']+)["']/i);
  if (m) return m[1];
  const { width, height } = svgSize(svg);
  return `0 0 ${width} ${height}`;
}

function parseSvgOutput(text: string): string {
  const raw = extractSvg(text);
  const err = validateSvg(raw);
  if (err) throw new OutputError(err);
  return sanitizeSvg(raw!);
}

function parseJson<T>(text: string): T {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new OutputError('no JSON object in output');
  try {
    return JSON.parse(m[0]) as T;
  } catch {
    throw new OutputError('invalid JSON');
  }
}

const str = (v: unknown, name: string, max = 4000): string => {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`missing ${name}`);
  return v.slice(0, max);
};
const svgIn = (v: unknown, name = 'svg'): string => compactForModel(str(v, name, 400_000));
const rect = (r: any): Rect => ({ x: +r.x || 0, y: +r.y || 0, w: Math.max(0, +r.w || 0), h: Math.max(0, +r.h || 0) });
const fmtRect = (r: Rect) => `x=${Math.round(r.x)} y=${Math.round(r.y)} w=${Math.round(r.w)} h=${Math.round(r.h)}`;

// --- model roles (distinct configurations) -------------------------------------------------
const ROLE: Record<string, string> = {
  model_1: 'You are model_1, a text-to-image illustrator that paints with SVG. You also edit your images: regenerating masked regions and applying edit instructions.',
  model_2: 'You are model_2, an image-conditioned illustrator that paints with SVG. Given structural guide images (renders of a 3D block-out scene, sketches, object renders) you produce a finished illustration that keeps the guide\'s composition: every object appears at the same position, size and silhouette, seen from the same viewpoint. You also make variations of an image.',
  model_3: 'You are model_3, an image segmentation model. You read SVG images and group their elements into meaningful segments (objects or regions), returning JSON.',
  model_4: 'You are model_4, an outpainting model working in SVG. You extend an image beyond its borders so that the scene continues seamlessly.',
  model_5: 'You are model_5, a monocular depth estimator for SVG images. You estimate how far each element is from the viewer, returning JSON.',
  model_6: 'You are model_6, a layout-to-image illustrator that paints with SVG. You turn a spatial layout with labelled regions into a finished illustration in which each label\'s content occupies its region.',
  model_7: 'You are model_7, an image-to-texture translator that paints with SVG. You translate an image into a seamless, tileable square material texture.',
  model_8: 'You are model_8, a foreground extraction (background removal) model for SVG images, returning JSON.',
  model_9: 'You are model_9, a text-to-object generator that paints with SVG. You draw one isolated object on a transparent background, suitable as a cut-out placed into a 3D scene.',
};

export interface Operation {
  build(input: any): ModelRequest;
  parse(text: string, input: any): any;
}

export const OPERATIONS: Record<string, Operation> = {
  // Process 2: (r5 instruction language) -> [model_1 generate]~ -> (r6 artifact visual)
  'model_1/generate': {
    build: (i) => ({
      system: ROLE.model_1,
      prompt: `Create an image for this prompt:\n"""${str(i.prompt, 'prompt')}"""\n\n${SVG_RULES(512, 512)}`,
    }),
    parse: (t) => ({ svg: parseSvgOutput(t) }),
  },

  // Process 10: (r6 + r30 mask) -> [model_1 modify]~ -> r6_2. Model paints a patch; the patch is
  // composited inside the mask so everything outside the mask stays unchanged.
  'model_1/modify-region': {
    build: (i) => {
      const svg = svgIn(i.svg);
      const { width, height } = svgSize(svg);
      const masks: Rect[] = (i.mask ?? []).map(rect);
      if (!masks.length) throw new Error('missing mask');
      return {
        system: ROLE.model_1,
        prompt: `IMAGE:\n${svg}\n\nMASK (regions to regenerate, in image coordinates):\n${masks.map(fmtRect).join('\n')}\n\nRepaint the masked regions with fresh content that fits the rest of the image (inpainting). Output an SVG with the same viewBox (0 0 ${width} ${height}) that contains ONLY the new content for the masked regions. Start with shapes that fully cover each masked rectangle (matching the surrounding background/colours), then add details. It will be clipped to the mask and placed on top of the original, so continue lines and colours across the mask border.\n\n${SVG_RULES(width, height)}`,
      };
    },
    parse: (t, i) => {
      const patch = parseSvgOutput(t);
      const original = sanitizeSvg(str(i.svg, 'svg', 400_000));
      const masks: Rect[] = (i.mask ?? []).map(rect);
      const id = `inpaint${Date.now().toString(36)}`;
      const clip = `<defs><clipPath id="${id}-mask">${masks.map((m) => `<rect x="${m.x}" y="${m.y}" width="${m.w}" height="${m.h}"/>`).join('')}</clipPath></defs>`;
      const svg = original.replace(/<\/svg>\s*$/i, `${clip}<g id="${id}" data-label="inpainted region" clip-path="url(#${id}-mask)">${inner(patch)}</g></svg>`);
      return { svg: ensureNamespaces(svg) };
    },
  },

  // Process 13: (r6 + r31 instruction language) -> [model_1 modify]~ -> r6_5
  'model_1/modify-instruction': {
    build: (i) => {
      const svg = svgIn(i.svg);
      const { width, height } = svgSize(svg);
      return {
        system: ROLE.model_1,
        prompt: `IMAGE:\n${svg}\n\nEDIT INSTRUCTION:\n"""${str(i.instruction, 'instruction')}"""\n\nReturn the edited image. Apply the instruction and keep everything it does not mention as it is (keep ids of unchanged elements).\n\n${SVG_RULES(width, height)}`,
      };
    },
    parse: (t) => ({ svg: parseSvgOutput(t) }),
  },

  // Processes 3, 4, 5: (guide visuals + instruction language) -> [model_2 generate]~ -> r10 / r14 / r19
  'model_2/generate': {
    build: (i) => {
      const guides: { name: string; description: string; svg: string }[] = (i.guides ?? []).map((g: any) => ({ name: str(g.name, 'guide name', 80), description: str(g.description, 'guide description', 400), svg: svgIn(g.svg) }));
      if (!guides.length) throw new Error('missing guides');
      const labels = guides.map((g, n) => `GUIDE ${n + 1} — ${g.name}: ${g.description}\n${g.svg}`).join('\n\n');
      return {
        system: ROLE.model_2,
        prompt: `${labels}\n\nPROMPT:\n"""${str(i.prompt, 'prompt')}"""\n\nPaint a finished illustration of the prompt that follows the guides' composition exactly (same viewpoint, same positions, sizes and outlines; the data-label of guide shapes tells you what each block is meant to be). Replace flat block-out colours with real materials, light and detail.\n\n${SVG_RULES(512, 512)}`,
      };
    },
    parse: (t) => ({ svg: parseSvgOutput(t) }),
  },

  // Process 12: (r6) -> [model_2 modify]~ -> r6_4 (variation)
  'model_2/modify': {
    build: (i) => {
      const svg = svgIn(i.svg);
      const { width, height } = svgSize(svg);
      return {
        system: ROLE.model_2,
        prompt: `IMAGE:\n${svg}\n\nMake a variation of this image: same subject and overall composition, but vary details, palette accents, shapes and rendering so it is clearly a new take.\n\n${SVG_RULES(width, height)}`,
      };
    },
    parse: (t) => ({ svg: parseSvgOutput(t) }),
  },

  // Processes 7, 8, 9: (image [+ region]) -> [model_3 extract] -> r23* segments
  'model_3/extract': {
    build: (i) => {
      const svg = svgIn(i.svg);
      const region = i.region ? rect(i.region) : null;
      return {
        system: ROLE.model_3,
        prompt: `IMAGE:\n${svg}\n\n${region ? `Focus on the region ${fmtRect(region)}: return the whole objects that lie inside or mostly inside it, plus the background regions it covers. ` : 'Segment the whole image into its distinct objects and regions (e.g. sky, ground, each building, each tree). '}A segment is a whole object (a fox, a house, a tree), never a part of one (not ear, tail, window): put all parts of an object in the same segment.Each segment lists the ids of the SVG elements that make it up (use ids exactly as they appear; prefer the id of a group when the whole group belongs to the segment) and its bounding box in image coordinates.\n\nOutput format: {"segments":[{"label":"short name","elementIds":["id1","id2"],"bbox":{"x":0,"y":0,"w":0,"h":0}}]}\n${JSON_RULES}`,
      };
    },
    parse: (t, i) => {
      const ids = svgIds(str(i.svg, 'svg', 400_000));
      const out = parseJson<{ segments?: any[] }>(t);
      const segments: Segment[] = (out.segments ?? [])
        .map((s) => ({
          label: String(s.label ?? 'segment').slice(0, 60),
          elementIds: (Array.isArray(s.elementIds) ? s.elementIds : []).map(String).filter((id: string) => ids.has(id)),
          bbox: rect(s.bbox ?? {}),
        }))
        .filter((s) => s.elementIds.length > 0);
      if (!segments.length) throw new OutputError('no valid segments (element ids must exist in the image)');
      return { segments };
    },
  },

  // Process 11: (r6) -> [model_4 expand]~ -> r6_3. The original is kept verbatim in the centre.
  'model_4/expand': {
    build: (i) => {
      const svg = svgIn(i.svg);
      const { width, height } = svgSize(svg);
      const pad = Math.round(Math.max(width, height) * 0.25);
      return {
        system: ROLE.model_4,
        prompt: `ORIGINAL IMAGE (${width}×${height}):\n${svg}\n\nThe canvas is being enlarged to ${width + 2 * pad}×${height + 2 * pad}. The original will be placed unchanged on top of your drawing at x=${pad}, y=${pad}, size ${width}×${height}. Paint the WHOLE enlarged canvas so that the scene continues seamlessly beyond every border of the original: extend the background, horizon, ground, and any objects cut off at the edges, and add fitting new content in the new margins. Under the original area just continue the background.\n\n${SVG_RULES(width + 2 * pad, height + 2 * pad)}`,
      };
    },
    parse: (t, i) => {
      const surround = parseSvgOutput(t);
      const original = sanitizeSvg(str(i.svg, 'svg', 400_000));
      const { width, height } = svgSize(original);
      const pad = Math.round(Math.max(width, height) * 0.25);
      const W = width + 2 * pad, H = height + 2 * pad;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><g id="outpaint" data-label="expanded surroundings">${inner(surround)}</g><svg id="original" data-label="original image" x="${pad}" y="${pad}" width="${width}" height="${height}" viewBox="${viewBoxOf(original)}">${inner(original)}</svg></svg>`;
      return { svg: ensureNamespaces(svg) };
    },
  },

  // Process 17: (r6 + r36 k) -> [model_5 extract] -> r37 depth per element
  'model_5/extract': {
    build: (i) => {
      const candidates: string[] = (i.candidates ?? []).map(String);
      if (!candidates.length) throw new Error('missing candidates');
      return {
        system: ROLE.model_5,
        prompt: `IMAGE:\n${svgIn(i.svg)}\n\nEstimate the depth of each of these elements: ${candidates.join(', ')}.\nDepth is 0 for the nearest thing to the viewer and 1 for the farthest (sky, distant background). The image will be split into ${Math.round(+i.k || 3)} depth layers, so make the depths separate the scene into plausible planes.\n\nOutput format: {"depth":{"elementId":0.5}}\n${JSON_RULES}`,
      };
    },
    parse: (t, i) => {
      const candidates: string[] = (i.candidates ?? []).map(String);
      const out = parseJson<{ depth?: Record<string, unknown> }>(t);
      const depth: Record<string, number> = {};
      candidates.forEach((id, n) => {
        const v = Number(out.depth?.[id]);
        // missing estimates fall back to painter's order: later-drawn elements are nearer
        depth[id] = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1 - n / Math.max(1, candidates.length - 1);
      });
      return { depth };
    },
  },

  // Process 16: (r1_3 view + r34 labels) -> [model_6 generate]~ -> r35
  'model_6/generate': {
    build: (i) => {
      const labels: SpatialLabel[] = (i.labels ?? []).map((l: any) => ({ id: String(l.id), text: str(l.text, 'label text', 200), rect: rect(l.rect) }));
      if (!labels.length) throw new Error('missing labels');
      return {
        system: ROLE.model_6,
        prompt: `SCENE LAYOUT (render of the 3D block-out, 512×512):\n${svgIn(i.layout, 'layout')}\n\nLABELLED REGIONS (what must appear where):\n${labels.map((l) => `- "${l.text}" at ${fmtRect(l.rect)}`).join('\n')}\n\nPaint one coherent illustration from this viewpoint. Each labelled region must contain what its label says, filling that region; unlabelled areas follow the layout's blocks.\n\n${SVG_RULES(512, 512)}`,
      };
    },
    parse: (t) => ({ svg: parseSvgOutput(t) }),
  },

  // Process 14: (r6) -> [model_7 translate]~ -> r32
  'model_7/translate': {
    build: (i) => ({
      system: ROLE.model_7,
      prompt: `IMAGE:\n${svgIn(i.svg)}\n\nTranslate this image into a seamless tileable material texture (512×512) that captures its palette, materials and motifs. Anything crossing the left edge must continue at the right edge, and top at bottom, so tiles join invisibly. No horizon, no single focal object.\n\n${SVG_RULES(512, 512)}`,
    }),
    parse: (t) => ({ svg: parseSvgOutput(t) }),
  },

  // Process 15: (r6) -> [model_8 extract] -> r33 (foreground ids; the cut-out is built from them)
  'model_8/extract': {
    build: (i) => ({
      system: ROLE.model_8,
      prompt: `IMAGE:\n${svgIn(i.svg)}\n\nIdentify the foreground subject(s). List the ids of the SVG elements that belong to the foreground (prefer group ids when a whole group is foreground). Background elements (sky, backdrop, floor, distant scenery, full-canvas rects) must NOT be listed.\n\nOutput format: {"foreground":["id1","id2"]}\n${JSON_RULES}`,
    }),
    parse: (t, i) => {
      const ids = svgIds(str(i.svg, 'svg', 400_000));
      const out = parseJson<{ foreground?: unknown[] }>(t);
      const foreground = (out.foreground ?? []).map(String).filter((id) => ids.has(id));
      if (!foreground.length) throw new OutputError('no valid foreground ids');
      return { foreground };
    },
  },

  // Process 18: (r1_3 + r39 instruction language) -> [model_9 generate]~ -> r40
  'model_9/generate': {
    build: (i) => ({
      system: ROLE.model_9,
      prompt: `Draw this object:\n"""${str(i.prompt, 'prompt')}"""\n\nFront view, centred, filling most of the canvas, standing on the bottom edge (its base touches y=512). Transparent background: no background rectangle, no ground, no scenery.\n\n${SVG_RULES(512, 512)}`,
    }),
    parse: (t) => ({ svg: parseSvgOutput(t) }),
  },
};
