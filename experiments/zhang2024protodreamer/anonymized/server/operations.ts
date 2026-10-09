import { randomUUID } from 'node:crypto';
import { callModel } from './model.ts';
import { extractSvg, viewBoxOf } from './svg.ts';
import type {
  DragEditRequest,
  GenerateRequest,
  RegionEditRequest,
  SvgImage,
  VariantsRequest,
} from '../shared/types.ts';

const SVG_RULES = `Output rules:
- Reply with ONE complete SVG document and nothing else (no markdown fences, no prose).
- Use only inline SVG shapes, paths, gradients, filters and text. No <script>, no <foreignObject>, no external images or fonts.
- Keep it under roughly 12000 characters.`;

// ---------- model_1: layout-conditioned image generator ----------
const MODEL_1_SYSTEM = `You are model_1, a layout-conditioned illustration generator that paints scenes as SVG.
You receive a scene prompt, a list of objects each with a bounding box, and numeric parameters.
Place every object inside its bounding box (how strictly depends on layoutAdherence, 0..1).
Fill the background so the whole canvas is a finished illustration.
${SVG_RULES}`;

/** model_1 generate~: r2 + r10 + r8* + r9* + r11 -> r12 */
export async function generateImage(req: GenerateRequest): Promise<SvgImage> {
  const { params } = req;
  const prompt = `${req.finalPrompt}

Per-object prompts and regions:
${req.objectPrompts
  .map((op, i) => {
    const r = req.regions[i];
    return `- ${op.text} -> box(x=${r.x}, y=${r.y}, w=${r.w}, h=${r.h})`;
  })
  .join('\n') || '(none)'}

Parameters: canvas ${params.width}x${params.height} (viewBox="0 0 ${params.width} ${params.height}"), seed=${params.seed}, layoutAdherence=${params.layoutAdherence}, detail=${params.detail}/5.`;
  const raw = await callModel(prompt, { system: MODEL_1_SYSTEM });
  return { id: randomUUID(), svg: extractSvg(raw, params.width, params.height), note: 'base' };
}

// ---------- model_2: image modifier (refinement variants and region edits) ----------
const MODEL_2_SYSTEM = `You are model_2, an SVG image modifier. You receive an existing SVG illustration and an instruction.
Return a modified version of the SVG. Preserve the canvas size and viewBox, and keep content that the instruction does not ask to change.
${SVG_RULES}`;

const VARIANT_DIRECTIONS = [
  'Refine: add detail, shading and texture while keeping composition and colours.',
  'Variation: keep the composition but explore a different colour palette and lighting.',
  'Variation: keep object positions but reinterpret shapes more expressively and add atmosphere.',
  'Variation: simplify into bold, clean shapes with strong contrast.',
];

/** model_2 modify~: r12 + r8* + r9* + r11 -> r13* (one call per variant, in parallel) */
export async function makeVariants(req: VariantsRequest): Promise<SvgImage[]> {
  const { params } = req;
  const n = Math.max(1, Math.min(4, params.variantCount));
  const objs = req.objectPrompts
    .map((op, i) => {
      const r = req.regions[i];
      return `- ${op.text} must stay within box(x=${r.x}, y=${r.y}, w=${r.w}, h=${r.h})`;
    })
    .join('\n');
  const jobs = Array.from({ length: n }, (_, i) =>
    callModel(
      `Instruction: ${VARIANT_DIRECTIONS[i % VARIANT_DIRECTIONS.length]}
Variant seed: ${params.seed + i + 1}. Detail level ${params.detail}/5. Layout adherence ${params.layoutAdherence}.
Objects:
${objs || '(none)'}

SVG to modify:
${req.base.svg}`,
      { system: MODEL_2_SYSTEM },
    ).then((raw) => ({
      id: randomUUID(),
      svg: extractSvg(raw, params.width, params.height),
      note: `variant ${i + 1}`,
    })),
  );
  const settled = await Promise.allSettled(jobs);
  const ok = settled.flatMap((s) => (s.status === 'fulfilled' ? [s.value] : []));
  if (!ok.length) throw (settled[0] as PromiseRejectedResult).reason;
  return ok;
}

/** model_2 modify~: r14 + r15 + r16 -> r17 */
export async function regionEdit(req: RegionEditRequest): Promise<SvgImage> {
  const { width, height } = viewBoxOf(req.image.svg);
  const r = req.region;
  const raw = await callModel(
    `Instruction: ${req.instruction}
Apply the instruction ONLY inside the rectangle x=${Math.round(r.x)}, y=${Math.round(r.y)}, w=${Math.round(r.w)}, h=${Math.round(r.h)} (viewBox coordinates). Everything outside the rectangle must stay visually unchanged.

SVG to modify:
${req.image.svg}`,
    { system: MODEL_2_SYSTEM },
  );
  return { id: randomUUID(), svg: extractSvg(raw, width, height), note: `region edit: ${req.instruction}` };
}

// ---------- model_3: point-drag editor ----------
const MODEL_3_SYSTEM = `You are model_3, a point-based drag editor for SVG illustrations.
You receive an SVG and a list of drag operations, each moving a handle point to a target point.
For each drag, find the content under the handle point and move or deform it so that point ends at the target, like dragging that part of the picture. Move attached parts plausibly; fill any revealed background; keep everything else the same.
Preserve the canvas size and viewBox.
${SVG_RULES}`;

/** model_3 modify~: r14 + r18* + r19* -> r20 */
export async function dragEdit(req: DragEditRequest): Promise<SvgImage> {
  const { width, height } = viewBoxOf(req.image.svg);
  const drags = req.handles
    .map((h, i) => {
      const t = req.targets[i];
      return `${i + 1}. handle (${Math.round(h.x)}, ${Math.round(h.y)}) -> target (${Math.round(t.x)}, ${Math.round(t.y)})`;
    })
    .join('\n');
  const raw = await callModel(`Drag operations (viewBox coordinates):\n${drags}\n\nSVG to edit:\n${req.image.svg}`, {
    system: MODEL_3_SYSTEM,
  });
  return { id: randomUUID(), svg: extractSvg(raw, width, height), note: `drag edit (${req.handles.length} points)` };
}
