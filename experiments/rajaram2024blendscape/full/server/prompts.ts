// One prompt per model operation in the design. Each function builds its prompt only from the
// representations present in the state before that step, and validates the model's output.

import { callModel, extractJson, extractSvg } from './model.ts';
import type { PromptDetails, SegmentPolygon, Rect, VideoLayout } from '../shared/types.ts';
import { STAGE_W, STAGE_H } from '../shared/types.ts';

const SVG_RULES = `Output rules:
- Reply with ONE complete SVG document and nothing else (no prose, no code fences).
- Use only vector primitives (rect, path, polygon, circle, ellipse, line, g, linearGradient, radialGradient, filter with feGaussianBlur). No <image>, <text>, <script>, <foreignObject>, external references or fonts.
- Draw a believable, painterly-but-photographic-looking scene: use gradients for lighting, consistent perspective, soft shadows. Keep it under about 30 KB.`;

export function sanitizeSvg(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '');
}

/** Ensures the SVG has the expected viewBox and explicit size so the client can rasterize it. */
export function normalizeSvg(svg: string, w: number, h: number): string {
  let s = sanitizeSvg(extractSvg(svg));
  s = s.replace(/<svg\b([^>]*)>/i, (_m, attrs: string) => {
    let a = attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '');
    if (!/viewBox/i.test(a)) a += ` viewBox="0 0 ${w} ${h}"`;
    if (!/xmlns=/i.test(a)) a += ' xmlns="http://www.w3.org/2000/svg"';
    return `<svg${a} width="${w}" height="${h}" preserveAspectRatio="none">`;
  });
  if (s.length < 200) throw new Error('generated SVG is implausibly small');
  return s;
}

function layoutText(layout: VideoLayout | undefined): string {
  if (!layout || !Object.keys(layout).length) return 'No participants are placed yet.';
  return Object.values(layout)
    .map((p, i) => {
      const h = p.scale * STAGE_H;
      const w = (h * 4) / 3;
      return `participant ${i + 1}: video frame x=${Math.round(p.x * STAGE_W - w / 2)}..${Math.round(p.x * STAGE_W + w / 2)}, y=${Math.round(p.y * STAGE_H - h)}..${Math.round(p.y * STAGE_H)} (head near the top, torso cut off at the bottom edge)`;
    })
    .join('\n');
}

const toPx = (r: Rect) => ({ x: Math.round(r.x * STAGE_W), y: Math.round(r.y * STAGE_H), w: Math.round(r.w * STAGE_W), h: Math.round(r.h * STAGE_H) });

// ---------------------------------------------------------------- model_2 modify (process 1)
/** Fills the area previously covered by the person in one video background. Returns an SVG patch for the hole's bounding box. */
export async function inpaintBackground(input: { background: string; hole: Rect; width: number; height: number }): Promise<string> {
  const bx = Math.round(input.hole.x * input.width), by = Math.round(input.hole.y * input.height);
  const bw = Math.max(8, Math.round(input.hole.w * input.width)), bh = Math.max(8, Math.round(input.hole.h * input.height));
  const reply = await callModel({
    role: 'model_2 modify (inpaint video background)',
    system: 'You are an image inpainting model. You fill masked holes in photographs so that the filled area continues the surrounding background seamlessly. You reply only with SVG.',
    images: [{ name: 'video_background_with_hole', dataUrl: input.background }],
    prompt: `The image is a ${input.width}x${input.height} webcam frame. The person was removed; the removed area is painted pure magenta (#ff00ff).
The hole's bounding box is x=${bx}, y=${by}, width=${bw}, height=${bh} (pixels).
Paint what the room behind the person most likely looks like inside that box: continue walls, shelves, edges, colours and lighting from the visible surroundings. Do not paint any person.
Produce an SVG with viewBox="0 0 ${bw} ${bh}" whose coordinates are relative to the top-left of the bounding box. Fill the whole box.
${SVG_RULES}`,
  });
  return normalizeSvg(reply, bw, bh);
}

// ---------------------------------------------------------------- model_1 expand (processes 2, 3, 4)
export function validatePromptDetails(raw: unknown): PromptDetails {
  const o = (raw ?? {}) as Record<string, unknown>;
  const strs = (v: unknown, max: number) =>
    (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim().slice(0, 80)).slice(0, max);
  const details: PromptDetails = {
    objects: strs(o.objects, 8),
    style: strs(o.style, 6),
    lighting: typeof o.lighting === 'string' ? o.lighting.slice(0, 120) : '',
    palette: strs(o.palette, 5),
  };
  if (!details.objects.length || !details.style.length) throw new Error('prompt_details must contain objects and style');
  return details;
}

export async function expand(input: { activity: string; theme: string; context?: string }): Promise<PromptDetails> {
  const reply = await callModel({
    role: 'model_1 expand',
    system: 'You are a set designer helping people create virtual meeting environments. You reply only with JSON.',
    prompt: `Meeting activity: ${input.activity || '(not given)'}
Visual theme: ${input.theme || '(not given)'}
${input.context ? `Context: ${input.context}\n` : ''}
Suggest what a shared virtual room for this meeting should contain and how it should look.
Return JSON: {"objects": [3-8 concrete physical objects suited to the activity, e.g. "long oak conference table"], "style": [3-6 stylistic qualities from the theme], "lighting": "one phrase", "palette": [3-5 colour names]}.
Include at least one piece of furniture that participants can sit behind (table, desk, counter).`,
  });
  return validatePromptDetails(extractJson(reply));
}

// ---------------------------------------------------------------- model_2 generate (process 2)
export async function inpaintEnvironment(input: { maskedBackgrounds: string; preserved: Rect[]; generationPrompt: string; layout: VideoLayout }): Promise<string> {
  const rects = input.preserved.map((r, i) => { const p = toPx(r); return `region ${i + 1}: x=${p.x} y=${p.y} w=${p.w} h=${p.h}`; }).join('\n') || '(none — generate the whole scene)';
  const reply = await callModel({
    role: 'model_2 generate (inpaint environment)',
    system: 'You are a diffusion inpainting model for virtual meeting rooms. You reply only with SVG.',
    images: [{ name: 'masked_backgrounds', dataUrl: input.maskedBackgrounds }],
    prompt: `The image is a ${STAGE_W}x${STAGE_H} canvas. The participants' real video backgrounds are preserved in these regions; everything painted magenta (#ff00ff) is a gap to fill:
${rects}

Prompt: ${input.generationPrompt}

Paint the whole ${STAGE_W}x${STAGE_H} scene as one coherent room that connects the preserved backgrounds: in the gaps, continue their colours, horizon line and lighting so seams are invisible, and place the prompt's objects there. Inside the preserved regions paint an approximation of what you see (it will be replaced by the real pixels, so match it closely near the edges).
Participants will be composited at these positions, so leave room for them and put furniture (tables/desks) in front of their lower bodies:
${layoutText(input.layout)}

Use viewBox="0 0 ${STAGE_W} ${STAGE_H}".
${SVG_RULES}`,
  });
  return normalizeSvg(reply, STAGE_W, STAGE_H);
}

// ---------------------------------------------------------------- model_3 modify (processes 3, 4)
export async function restyle(input: { source: string; prompt: string; structure: number; layout: VideoLayout }): Promise<string> {
  const s = Math.max(0, Math.min(1, input.structure));
  const guidance = s > 0.75 ? 'Keep the geometry almost exactly: same walls, edges, vanishing points, furniture outlines and positions; change materials, colours, decoration and lighting.'
    : s > 0.4 ? 'Keep the overall layout (room shape, horizon, major furniture positions) but you may change the shape and style of objects and add new ones.'
    : 'Use the image only as a loose composition guide; you may reinvent most of the scene.';
  const reply = await callModel({
    role: 'model_3 modify (image-to-image with structural conditioning)',
    system: 'You are an image-to-image diffusion model with structural (edge/depth) conditioning. You reply only with SVG.',
    images: [{ name: 'source_environment', dataUrl: input.source }],
    prompt: `Restyle the source image (${STAGE_W}x${STAGE_H}) according to this prompt:
${input.prompt}

Structure preservation strength: ${s.toFixed(2)} (0 = free, 1 = strict). ${guidance}
Participants will be composited at these positions; keep or add furniture in front of their lower bodies:
${layoutText(input.layout)}

Use viewBox="0 0 ${STAGE_W} ${STAGE_H}" and fill the whole canvas.
${SVG_RULES}`,
  });
  return normalizeSvg(reply, STAGE_W, STAGE_H);
}

// ---------------------------------------------------------------- model_4 modify (process 5)
export async function editRegion(input: { environment: string; region: Rect; instruction: string }): Promise<string> {
  const p = toPx(input.region);
  const w = Math.max(8, p.w), h = Math.max(8, p.h);
  const reply = await callModel({
    role: 'model_4 modify (grounded region edit)',
    system: 'You are a grounded text-to-image model that regenerates one boxed region of an image according to an instruction. You reply only with SVG.',
    images: [{ name: 'environment', dataUrl: input.environment }],
    prompt: `The image is ${STAGE_W}x${STAGE_H}. Region to regenerate (outlined in the image with a dashed cyan box): x=${p.x}, y=${p.y}, width=${w}, height=${h}. The region's centre is at (${p.x + w / 2}, ${p.y + h / 2}) and it spans ${Math.round((w / STAGE_W) * 100)}% of the width, so size objects to that scale and perspective.
Instruction: ${input.instruction}
If the instruction removes something, paint the background that would be behind it. If it adds something, draw it at a size that fits the region and the room's perspective, with the surrounding background around it.
Match the lighting, colours and style of the surrounding image so the edges blend. Do not draw the cyan outline.
Produce an SVG with viewBox="0 0 ${w} ${h}" whose coordinates are relative to the region's top-left. Fill the whole region.
${SVG_RULES}`,
  });
  return normalizeSvg(reply, w, h);
}

// ---------------------------------------------------------------- model_5 extract (processes 2–5)
export function validateSegments(raw: unknown): SegmentPolygon[] {
  const o = (raw ?? {}) as { objects?: unknown };
  const list = Array.isArray(o.objects) ? o.objects : [];
  const out: SegmentPolygon[] = [];
  for (const item of list.slice(0, 8)) {
    const it = item as { label?: unknown; points?: unknown };
    if (!Array.isArray(it.points)) continue;
    const pts = it.points
      .filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
      .map(([x, y]) => [Math.min(1, Math.max(0, x / STAGE_W)), Math.min(1, Math.max(0, y / STAGE_H))] as [number, number]);
    if (pts.length < 3) continue;
    out.push({ label: typeof it.label === 'string' ? it.label.slice(0, 40) : 'object', points: pts });
  }
  return out;
}

export async function segment(input: { environment: string; svg?: string; layout: VideoLayout }): Promise<SegmentPolygon[]> {
  const reply = await callModel({
    role: 'model_5 extract (semantic segmentation)',
    system: 'You are a semantic segmentation model. You return precise polygons in pixel coordinates as JSON.',
    images: [{ name: 'environment', dataUrl: input.environment }],
    prompt: `Segment the ${STAGE_W}x${STAGE_H} image. Find the foreground furniture/objects that people in the room would sit or stand BEHIND (tables, desks, counters, sofa backs, podiums, low walls, large plants in the front). Ignore walls, floors, ceilings, windows and background objects.
Participants are placed at:
${layoutText(input.layout)}
Only return objects whose top edge is in the lower half of a participant frame or below it, so they hide the cut-off bottom of the frame and never cover a face. Real photographic patches (the participants' own backgrounds) are not objects.
${input.svg ? `The image was rendered from this SVG; use its shapes to get exact coordinates:\n${input.svg.slice(0, 40000)}\n` : ''}
Return JSON: {"objects": [{"label": "conference table", "points": [[x,y], ...]}]} with 0-6 objects, each polygon 4-24 points in pixel coordinates tracing the object's visible outline.`,
  });
  return validateSegments(extractJson(reply));
}
