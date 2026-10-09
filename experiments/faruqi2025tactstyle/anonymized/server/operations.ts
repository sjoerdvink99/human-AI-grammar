/**
 * Model operations from the design. One prompt per operation.
 *   process 1: [model train]        -> trainModel()
 *   process 2: [model generate]~    -> generateHeightmap({mode:'global'})   (r10+r8+r9+r4 -> r11)
 *   process 3: [model generate]~    -> generateHeightmap({mode:'region'})   (r19+r17+r18+r4 -> r20)
 */
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { callModel, extractJson } from './model';
import type { GenerateRequest, GenerateResponse, TrainRequest, TrainResponse, TrainingSpec, Weights } from '../src/shared';

// ---------- validation (pure, unit-tested) ----------

export function parseTrainingSpec(code: string): TrainingSpec {
  let spec: unknown;
  try {
    spec = JSON.parse(code);
  } catch (e) {
    throw new Error(`Training spec (r1) is not valid JSON: ${(e as Error).message}`);
  }
  const s = spec as TrainingSpec;
  if (!s || typeof s !== 'object' || !Array.isArray(s.parameters) || s.parameters.length === 0)
    throw new Error('Training spec (r1) needs a non-empty "parameters" array');
  for (const p of s.parameters) {
    if (typeof p.name !== 'string' || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(p.name))
      throw new Error(`Invalid parameter name: ${JSON.stringify(p.name)}`);
    if (typeof p.min !== 'number' || typeof p.max !== 'number' || p.min >= p.max)
      throw new Error(`Parameter ${p.name} needs numeric min < max`);
  }
  return s;
}

export function validateWeights(raw: unknown, spec: TrainingSpec): { weights: Weights; warnings: string[] } {
  const warnings: string[] = [];
  const obj = (raw ?? {}) as Record<string, unknown>;
  const weights: Weights = {};
  for (const p of spec.parameters) {
    const v = Number(obj[p.name]);
    if (!Number.isFinite(v)) throw new Error(`Model did not return a numeric weight for "${p.name}"`);
    const clamped = Math.min(p.max, Math.max(p.min, v));
    if (clamped !== v) warnings.push(`${p.name}=${v} was outside [${p.min}, ${p.max}] and was clamped`);
    weights[p.name] = clamped;
  }
  return { weights, warnings };
}

/** Validate and sanitise a generated SVG heightmap (r11 / r20). Throws if unusable. */
export function validateSvg(text: string): string {
  const m = text.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('Model output contains no <svg> element');
  let svg = m[0];
  if (/<script|<foreignObject|\son\w+\s*=|<image|<iframe/i.test(svg))
    throw new Error('Generated SVG contains disallowed elements');
  if (/(?:href|src)\s*=\s*["'](?!#)/i.test(svg)) throw new Error('Generated SVG references external resources');
  if (!/xmlns\s*=/.test(svg)) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/viewBox\s*=/.test(svg)) svg = svg.replace(/<svg/i, '<svg viewBox="0 0 256 256"');
  // Force a fixed raster size so the browser rasterises consistently.
  svg = svg.replace(/<svg([^>]*)>/i, (_all, attrs: string) => {
    const cleaned = attrs.replace(/\s(width|height)\s*=\s*["'][^"']*["']/gi, '');
    return `<svg${cleaned} width="256" height="256">`;
  });
  if (svg.length > 200_000) throw new Error('Generated SVG is too large');
  return svg;
}

// ---------- [model train] ----------

function writeDataUrl(dir: string, name: string, dataUrl: string): string {
  const m = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
  if (!m) throw new Error(`${name}: not a base64 image data URL`);
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const file = join(dir, `${name}.${ext}`);
  writeFileSync(file, Buffer.from(m[2], 'base64'));
  return file;
}

export async function trainModel(req: TrainRequest): Promise<TrainResponse> {
  const spec = parseTrainingSpec(req.trainingSpec);
  const n = Math.min(req.exampleTerrains.length, req.exampleSketches.length);
  if (n === 0) throw new Error('Need at least one terrain/sketch pair (r2*, r3*)');
  if (req.exampleTerrains.length !== req.exampleSketches.length)
    throw new Error(`r2* has ${req.exampleTerrains.length} images but r3* has ${req.exampleSketches.length}; pairs are matched by index`);

  const dir = mkdtempSync(join(tmpdir(), 'systemx-train-'));
  try {
    const pairs: string[] = [];
    for (let i = 0; i < n; i++) {
      const t = writeDataUrl(dir, `terrain_${i}`, req.exampleTerrains[i]);
      const s = writeDataUrl(dir, `sketch_${i}`, req.exampleSketches[i]);
      pairs.push(`Pair ${i}: sketch=${s}  terrain=${t}`);
    }
    const prompt = `You are the training step of a sketch-to-terrain generator.
You learn a compact numeric STYLE VECTOR from paired examples. Each pair is a user SKETCH image
(mid-grey background; white strokes = ridges, black strokes = valleys, blue strokes = rivers, orange dots = peaks)
and the TERRAIN heightmap image (grayscale, white = high, black = low) that the sketch produced.

Training specification (code, JSON):
${req.trainingSpec}

Read every image file listed below with the Read tool and study how terrain relates to sketch across all pairs:
${pairs.join('\n')}

Estimate one value per parameter in the specification, within its [min, max] range, that best describes the
mapping/style shared by these examples, so that a generator conditioned on these weights reproduces it.

Reply with ONLY a JSON object, no prose, of the form:
{"weights": {${spec.parameters.map((p) => `"${p.name}": <number>`).join(', ')}}, "rationale": "<one or two sentences>"}`;

    const res = await callModel(prompt, { readableDir: dir });
    const json = extractJson(res.text) as { weights?: unknown; rationale?: unknown };
    const { weights, warnings } = validateWeights(json.weights, spec);
    return { weights, rationale: String(json.rationale ?? ''), warnings };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---------- [model generate]~ ----------

function gridToText(grid: number[][]): string {
  return grid.map((row) => row.join('')).join('\n');
}

export function buildGeneratePrompt(req: GenerateRequest): string {
  const { conditioning, controls, weights, mode } = req;
  const strokes = conditioning.strokes
    .map(
      (s, i) =>
        `${i + 1}. ${s.kind}: ${s.points
          .map(([x, y]) => `(${Math.round(x * 256)},${Math.round(y * 256)})`)
          .join(' ')}`,
    )
    .join('\n');
  const rows = conditioning.grid.length;
  const scope =
    mode === 'global'
      ? 'the WHOLE terrain'
      : 'ONE REGION of a larger terrain. The frame includes a context margin around the region; keep elevations near the frame border close to the existing grid so the patch blends seamlessly';
  return `You are a terrain heightmap generator. Produce ${scope} as an SVG heightmap image.

OUTPUT FORMAT: a single <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"> element and nothing else.
- Grayscale only: luminance encodes elevation (black #000 = lowest, white #fff = highest).
- Start with a full-size background <rect> whose grey matches the average existing elevation.
- Build landforms with shapes filled by radialGradient/linearGradient, blurred strokes (feGaussianBlur), and
  optionally feTurbulence (type="fractalNoise", seed=${controls.seed}) blended at low opacity for fine detail.
- No text, no <image>, no scripts, no external references. Keep it under 12 KB.

EXISTING ELEVATION (${rows}x${rows} grid over the 256x256 frame, row 0 at top, 0 = low, 9 = high):
${gridToText(conditioning.grid)}

USER SKETCH (coordinates in the 256x256 frame). Honour every stroke:
- ridge: a raised crest along the polyline; valley: a depression along it; river: a narrow low channel that
  descends consistently; peak: a high summit at the point.
${strokes || '(no strokes: keep the existing landforms and add plausible detail)'}

CONTROLS: detail=${controls.detail.toFixed(2)} (0 smooth .. 1 very detailed), seed=${controls.seed},
heightScale=${controls.heightScale.toFixed(2)}, strength=${controls.strength.toFixed(2)} (how strongly your output will replace the existing terrain).

LEARNED STYLE WEIGHTS (from training; follow this style):
${Object.entries(weights)
  .map(([k, v]) => `- ${k}: ${v.toFixed(3)}`)
  .join('\n')}

Respond with the SVG only.`;
}

export async function generateHeightmap(req: GenerateRequest): Promise<GenerateResponse> {
  if (!req.weights || Object.keys(req.weights).length === 0) throw new Error('Weights (r4) are required; train first');
  const prompt = buildGeneratePrompt(req);
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await callModel(attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was rejected (${lastErr?.message}). Output a valid SVG only.`);
    try {
      const svg = validateSvg(res.text);
      return { svg, summary: `${req.mode} generation, ${req.conditioning.strokes.length} strokes, ${(res.durationMs ?? 0) / 1000}s` };
    } catch (e) {
      lastErr = e as Error;
    }
  }
  throw lastErr ?? new Error('Generation failed');
}
