// The three model steps of the design. Each has one prompt built only from the representations
// in the state that precedes it. The "diffusion model" is emulated by the text model writing SVG.
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { callModel } from './model.js';
import { normalizeSvg, compositeRegion, regionBBox, regionToPaths } from './svg.js';

// Shared "LoRA": the filigree style every generation is conditioned on.
const FILIGREE_STYLE = `You are the image generator of a Chinese filigree (花丝) design tool. You stand in for a diffusion model
fine-tuned on traditional Chinese filigree jewellery and metalwork. You "render" images by writing a single SVG document.

Visual style you must follow:
- Fine metal wire work: thin, continuous, round-capped strokes (stroke-width 0.8–3) in gold (#d4a64a, #f3d27a, #a87a22) or silver (#d9dde2, #9aa3ad) with linear/radial gradients for metallic sheen.
- Characteristic filigree structures: S- and C-scroll fillings, tight spirals, twisted-rope borders (repeated small diagonal ticks or double strokes), granulation beads (tiny circles), openwork frames filled with fine wire.
- Gems and inlays as small shapes with radial gradients (ruby, sapphire, jade, pearl, coral); kingfisher blue (#1f6fb2 → #46b3d8) or enamel as flat inlaid cells.
- Rich, dense, symmetrical ornament typical of Ming/Qing court filigree unless the prompt asks otherwise. Product-photo look: the object centred on a plain background (dark #141414 by default) with a soft shadow.
- No text, letters, watermarks, signatures or frames around the canvas.

Output rules:
- Reply with ONLY the SVG document, starting with <svg and ending with </svg>. No explanation, no markdown fences.
- Root element: xmlns="http://www.w3.org/2000/svg" and the exact viewBox requested.
- Use only SVG shapes, paths, gradients, filters, <use> and <defs>. No <script>, <foreignObject>, <image>, external URLs or CSS imports.
- Keep the file under about 60 KB: use <defs> + <use> with rotate/scale transforms for repeated motifs.`;

const DIVERGENT_DIRECTIONS = [
  'a classic, strictly symmetrical composition',
  'a radial or medallion composition with layered rings of wire',
  'an asymmetric, flowing composition with scrolling vines',
  'a bolder, more contemporary interpretation with airy openwork and fewer, larger elements',
];

async function generateSvg(prompt, width, height, extra = {}) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel({ system: FILIGREE_STYLE, prompt, ...extra });
    try {
      return normalizeSvg(text, width, height);
    } catch (e) {
      lastErr = e; // invalid generative output: regenerate once
    }
  }
  throw lastErr;
}

/** Process 1: [model generate]~  keywords_1 + generation_settings_1 → design_images_1* */
export async function generateDesigns(keywords, settings) {
  const { width, height, count } = settings;
  const jobs = Array.from({ length: count }, (_, i) => {
    const prompt = `Design keywords: ${keywords}

Canvas: viewBox="0 0 ${width} ${height}".
This is alternative ${i + 1} of ${count}. Explore ${DIVERGENT_DIRECTIONS[i % DIVERGENT_DIRECTIONS.length]}, so it is clearly different from the other alternatives while matching all keywords.

Render the filigree design now as one SVG.`;
    return generateSvg(prompt, width, height).then(
      (svg) => ({ ok: true, svg, width, height }),
      (e) => ({ ok: false, error: e.message })
    );
  });
  const results = await Promise.all(jobs);
  const images = results.filter((r) => r.ok).map(({ svg, width, height }) => ({ svg, width, height }));
  if (!images.length) throw new Error(results[0]?.error || 'Generation failed');
  return { images, failed: results.filter((r) => !r.ok).length };
}

function weightGuidance(w) {
  if (w >= 0.75) return 'Follow the reference very closely: trace its outer silhouette, proportions and the position of every major part; only translate the surfaces into filigree wire work.';
  if (w >= 0.45) return 'Keep the reference\'s overall silhouette and composition, but freely reinterpret the inner details as filigree ornament.';
  if (w >= 0.2) return 'Use the reference loosely: keep its general layout and main shape idea, but feel free to change proportions and details.';
  return 'Treat the reference only as a mood/inspiration; the text description dominates.';
}

/** Process 2: [model generate]~  reference_image_1 + image_prompt_1 + image_weight_1 → render_1 */
export async function generateRender({ reference, imagePrompt, imageWeight, width, height }) {
  const guidance = `Structural guidance strength (image weight) = ${imageWeight} on a 0–1 scale. ${weightGuidance(imageWeight)}`;
  if (reference.mime === 'image/svg+xml') {
    const refText = reference.bytes.toString('utf8').slice(0, 40000);
    const prompt = `Reference image (SVG source, use it like a ControlNet edge/shape map):\n${refText}\n\nText description: ${imagePrompt}\n\n${guidance}\n\nCanvas: viewBox="0 0 ${width} ${height}". Map the reference's composition onto this canvas. Render the filigree design as one SVG.`;
    return generateSvg(prompt, width, height);
  }
  const dir = await mkdtemp(path.join(tmpdir(), 'filigree-ref-'));
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[reference.mime];
  const file = path.join(dir, `reference.${ext}`);
  try {
    await writeFile(file, reference.bytes);
    const prompt = `First use the Read tool to look at the reference sketch/image at: ${file}
Use it like a ControlNet edge/shape map: note its outline, main shapes, their positions and the composition.

Text description: ${imagePrompt}

${guidance}

Canvas: viewBox="0 0 ${width} ${height}". Map the reference's composition onto this canvas (it fills the canvas the same way). Then reply with ONLY the filigree rendering as one SVG.`;
    return await generateSvg(prompt, width, height, { readDirs: [dir] });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Process 3: [model modify]~  render_1 + region_1 + edit_prompt_1 → render_1 (next version) */
export async function redrawRegion({ renderSvg, region, editPrompt, width, height, tag }) {
  const bbox = regionBBox(region, width, height);
  const prompt = `Current design (SVG, viewBox="0 0 ${width} ${height}"):
${renderSvg.slice(0, 120000)}

The designer brushed over a region to redraw. Its bounding box is x=${bbox.x}, y=${bbox.y}, width=${bbox.width}, height=${bbox.height}.
Exact brushed area (white round-capped strokes in the same coordinates):
${regionToPaths(region)}

Requested change in that area: ${editPrompt}

Inpaint: produce a PATCH image — one SVG with viewBox="0 0 ${width} ${height}" — that contains only the new content for the brushed area:
- First fill the brushed area's bounding box (with a little margin) with the design's background, so the old content there is covered.
- Then draw the requested new element(s) in place, at the same scale, metal colour and wire style as the surrounding design, connecting to the wires that run into the area.
- Do not redraw anything outside the bounding box; the tool will mask your patch to the brushed area and keep the rest of the design unchanged.
Reply with ONLY the patch SVG.`;
  const patch = await generateSvg(prompt, width, height);
  return compositeRegion(renderSvg, patch, region, width, height, tag);
}
