// Model steps of the design. One prompt per operation, built only from the representations
// in the state preceding that step. Every output is validated before it is returned.
import { CATEGORY_LABELS, CATEGORY_LETTER, CATEGORY_COLORS } from "../src/domain/materials.ts";
import { IMAGE_H, IMAGE_W, MASK_COLS, MASK_ROWS } from "../src/domain/types.ts";
import type {
  ColorMask, ControlWeights, DragRequest, GenerateRequest, InpaintRequest, RefineRequest,
} from "../src/domain/types.ts";
import { compositeInpaint, SvgValidationError, validateFragment, validateSvg } from "../src/tools/svg.ts";
import { callModel } from "./provider.ts";

const CELL_W = IMAGE_W / MASK_COLS;
const CELL_H = IMAGE_H / MASK_ROWS;

const SVG_RULES = `Output rules:
- Reply with ONE complete SVG document and nothing else (no prose, no code fences).
- Root: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${IMAGE_W} ${IMAGE_H}" width="${IMAGE_W}" height="${IMAGE_H}">.
- Top-down (plan) view filling the whole canvas. Use shapes, paths, gradients, patterns and filters only.
- No <script>, no <foreignObject>, no event handlers, no external or raster images, no text labels.
- Group content per region: <g id="region-building">, <g id="region-greenery">, <g id="region-water">, <g id="region-road">, <g id="region-plaza">, plus <g id="ground"> for the background.
- Keep it under about 40 KB: prefer reusable <defs> (patterns, gradients) over thousands of tiny shapes.`;

/** Retry once with the validation error fed back; a model step either returns valid output or throws. */
async function withValidation<T>(
  role: string,
  system: string,
  prompt: string,
  validate: (text: string) => T,
): Promise<T> {
  let lastErr = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous reply was rejected: ${lastErr}. Follow the output rules exactly.`;
    const text = await callModel({ role, system, prompt: p });
    try {
      return validate(text);
    } catch (e) {
      if (!(e instanceof SvgValidationError)) throw e;
      lastErr = e.message;
      console.warn(`[${role}] invalid output (attempt ${attempt + 1}): ${lastErr}`);
    }
  }
  throw new Error(`${role}: output failed validation twice (${lastErr})`);
}

function legend(): string {
  return (Object.keys(CATEGORY_LETTER) as (keyof typeof CATEGORY_LETTER)[])
    .map((c) => `${CATEGORY_LETTER[c]} = ${CATEGORY_LABELS[c]} (block colour rgb(${CATEGORY_COLORS[c].join(",")}))`)
    .join("\n");
}

function describeMasks(masks: ColorMask[], weights: ControlWeights): string {
  return masks
    .map((m) =>
      `- ${m.category}: ${(m.areaFraction * 100).toFixed(0)}% of the site, bounding box x=${m.bbox.x} y=${m.bbox.y} w=${m.bbox.w} h=${m.bbox.h}, region weight ${weights.regions[m.category]}`,
    )
    .join("\n");
}

function maskGrid(m: ColorMask): string {
  return m.grid.map((row) => row.replace(/0/g, ".").replace(/1/g, "#")).join("\n");
}

// ---------------------------------------------------------------- model_1 generate
const MODEL_1_SYSTEM = `You are model_1, a layout-conditioned image generator for site design. You turn a text prompt plus a structural control map captured from a physical block model into a plan-view design scheme, drawn as SVG. The control map is authoritative for WHERE things are; the prompt decides WHAT they look like.

${SVG_RULES}`;

export async function generateInitialScheme(req: GenerateRequest): Promise<string> {
  const prompt = `PROMPT (styled_prompt):
${req.styledPrompt}

CONTROL MAP (from captured_image): ${MASK_ROWS} rows x ${MASK_COLS} columns, each cell is ${CELL_W}x${CELL_H} px on the ${IMAGE_W}x${IMAGE_H} canvas. Row 0 is the top.
${legend()}
. = empty site (ground)

${req.layoutMap.join("\n")}

REGIONS (color_masks):
${describeMasks(req.colorMasks, req.controlWeights)}

CONTROL WEIGHTS: layout ${req.controlWeights.layout} (1 = follow region boundaries exactly, lower = boundaries may soften), style ${req.controlWeights.style} (1 = strong stylisation).

Draw the initial design scheme.`;
  return withValidation("model_1 generate", MODEL_1_SYSTEM, prompt, validateSvg);
}

// ---------------------------------------------------------------- model_2 modify (regional refinement + inpainting)
const MODEL_2_SYSTEM = `You are model_2, a region-prompted refinement model. You receive an existing plan-view design scheme as SVG and refine specific regions according to region prompts, keeping the overall composition, style and the positions of regions intact.`;

const VARIATIONS = [
  "Variation A: faithful — refine detail and materials while staying close to the input.",
  "Variation B: richer — add more detail, texture and secondary elements inside each region.",
  "Variation C: bolder — reinterpret each region more freely within its mask (shapes, arrangement), still respecting the masks.",
  "Variation D: calmer — simplify, reduce clutter, emphasise clear hierarchy.",
];

export async function refineRegions(req: RefineRequest): Promise<string[]> {
  const count = Math.max(1, Math.min(4, req.count));
  const regions = req.colorMasks
    .map((m) => {
      const lp = req.localPrompts.find((l) => l.category === m.category);
      return `### Region ${m.category} (weight ${req.controlWeights.regions[m.category]})
Local prompt: ${lp?.text ?? "(none)"}
Mask (# = inside, ${MASK_COLS}x${MASK_ROWS} cells of ${CELL_W}x${CELL_H} px):
${maskGrid(m)}`;
    })
    .join("\n\n");
  const base = `INITIAL SCHEME (SVG):
${req.initialScheme}

REGION PROMPTS AND MASKS:
${regions}

CONTROL WEIGHTS: layout ${req.controlWeights.layout}, style ${req.controlWeights.style}. A higher region weight means the local prompt must be followed more visibly.
`;
  const system = `${MODEL_2_SYSTEM}\n\nTask: produce a refined version of the whole scheme in which each masked region realises its local prompt.\n\n${SVG_RULES}`;
  const jobs = Array.from({ length: count }, (_, i) =>
    withValidation(`model_2 modify #${i + 1}`, system, `${base}\n${VARIATIONS[i % VARIATIONS.length]}\n\nReturn the refined scheme.`, validateSvg),
  );
  const settled = await Promise.allSettled(jobs);
  const svgs = settled.filter((s): s is PromiseFulfilledResult<string> => s.status === "fulfilled").map((s) => s.value);
  if (svgs.length === 0) {
    const reasons = settled.map((s) => (s.status === "rejected" ? String(s.reason) : "")).join("; ");
    throw new Error(`model_2: no candidate succeeded (${reasons})`);
  }
  return svgs;
}

export async function inpaintRegion(req: InpaintRequest): Promise<string> {
  const b = req.maskedRegion.bbox;
  const system = `${MODEL_2_SYSTEM}

Task: local inpainting. Redraw ONLY the masked region according to the edit instruction so it blends seamlessly with its surroundings (same style, palette, line weight).

Output rules:
- Reply with ONE SVG <g>…</g> element and nothing else (no prose, no code fences, no <svg> root).
- Coordinates are in the scheme's ${IMAGE_W}x${IMAGE_H} space.
- Start the group with a background shape that fully covers the masked bounding box, then draw the new content. Anything outside the mask will be clipped away automatically.
- No <script>, <foreignObject>, event handlers, external images or text labels.`;
  const prompt = `CURRENT SCHEME (SVG):
${req.scheme}

MASKED REGION: bounding box x=${b.x} y=${b.y} w=${b.w} h=${b.h}; painted as ${req.maskedRegion.stamps.length} brush circles:
${req.maskedRegion.stamps.slice(0, 120).map((s) => `(${Math.round(s.x)},${Math.round(s.y)}) r=${Math.round(s.r)}`).join(" ")}

EDIT INSTRUCTION (local_edit): ${req.localEdit}

Return the replacement <g> for the masked region.`;
  const fragment = await withValidation("model_2 modify (inpaint)", system, prompt, validateFragment);
  const editId = `edit-${Date.now().toString(36)}`;
  return validateSvg(compositeInpaint(req.scheme, fragment, req.maskedRegion, editId));
}

// ---------------------------------------------------------------- model_3 modify (drag editing)
const MODEL_3_SYSTEM = `You are model_3, a point-based drag editing model. Given a plan-view design scheme as SVG and pairs of handle points with displacement vectors, you move the content under each handle point by its vector, deforming or stretching neighbouring content plausibly so the scheme stays coherent. Content far from any handle must stay unchanged. Preserve style, palette and region grouping.

${SVG_RULES}`;

export async function dragEdit(req: DragRequest): Promise<string> {
  const pairs = req.anchors
    .map((a, i) => {
      const d = req.displacements[i] ?? { dx: 0, dy: 0 };
      return `- handle ${i + 1} at (${Math.round(a.x)}, ${Math.round(a.y)}) → move by (${Math.round(d.dx)}, ${Math.round(d.dy)}) to (${Math.round(a.x + d.dx)}, ${Math.round(a.y + d.dy)})`;
    })
    .join("\n");
  const prompt = `CURRENT SCHEME (SVG):
${req.scheme}

HANDLES AND DISPLACEMENTS (canvas px, y grows downwards):
${pairs}

Identify which element(s) each handle point lies on, move/deform them by the displacement, and return the full adjusted scheme.`;
  return withValidation("model_3 modify", MODEL_3_SYSTEM, prompt, validateSvg);
}
