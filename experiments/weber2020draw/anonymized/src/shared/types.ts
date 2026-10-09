// Representations of the design, named after their identifiers.

/** r2 — selection spatial: a rectangular region in image pixel coordinates. */
export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Shape codes used in the first slot of each primitive vector. */
export const SHAPES = ["ellipse", "rect", "triangle"] as const;

/**
 * r3 — artifact numeric: the trained parameter set.
 * Each primitive is a numeric vector [shape, cx, cy, rx, ry, angle, r, g, b, a].
 */
export interface Params {
  width: number;
  height: number;
  background: [number, number, number];
  primitives: number[][];
}

/** r4 — artifact visual: SVG markup produced by the translate step. */
export interface Render {
  svg: string;
}

/** r6 — instruction numeric: how strokes are blended before refitting. */
export interface Blend {
  opacity: number;
  scale: number;
}

/** r8 — instruction numeric: primitive budget for refocusing. */
export type Budget = number;

/** r9 — instruction categorical: export format. */
export const FORMATS = ["png", "jpeg", "webp", "svg"] as const;
export type Format = (typeof FORMATS)[number];

export type TrainMode = "initial" | "refit" | "refocus";

export interface TrainRequest {
  mode: TrainMode;
  /** PNG data URL: r1 (initial), r7 (refit) or r4 (refocus). */
  image: string;
  region: Region;
  width: number;
  height: number;
  /** r3_1, present for refit / refocus. */
  params?: Params;
  /** r6, present for refit. */
  blend?: Blend;
  /** r8, present for refocus. */
  budget?: Budget;
}

export interface TranslateRequest {
  params: Params;
  region: Region;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Validates and normalizes a model-produced parameter set (r3). Throws on unusable output. */
export function validateParams(raw: unknown, width: number, height: number, maxPrimitives = 160): Params {
  if (!raw || typeof raw !== "object") throw new Error("params is not an object");
  const o = raw as Record<string, unknown>;
  const bg = Array.isArray(o.background) ? o.background : [255, 255, 255];
  const background = [0, 1, 2].map((i) => clamp(Math.round(Number(bg[i]) || 0), 0, 255)) as [number, number, number];
  if (!Array.isArray(o.primitives)) throw new Error("params.primitives missing");
  const primitives: number[][] = [];
  for (const p of o.primitives) {
    if (!Array.isArray(p) || p.length < 10) continue;
    const n = p.slice(0, 10).map(Number);
    if (n.some((v) => !Number.isFinite(v))) continue;
    const [shape, cx, cy, rx, ry, angle, r, g, b, a] = n;
    primitives.push([
      clamp(Math.round(shape), 0, SHAPES.length - 1),
      clamp(cx, -width, 2 * width),
      clamp(cy, -height, 2 * height),
      clamp(Math.abs(rx), 0.5, 2 * width),
      clamp(Math.abs(ry), 0.5, 2 * height),
      ((angle % 360) + 360) % 360,
      clamp(Math.round(r), 0, 255),
      clamp(Math.round(g), 0, 255),
      clamp(Math.round(b), 0, 255),
      clamp(a, 0.05, 1),
    ]);
    if (primitives.length >= maxPrimitives) break;
  }
  if (primitives.length === 0) throw new Error("no valid primitives");
  return { width, height, background, primitives };
}

/** Removes anything executable from model-produced SVG and checks it is an <svg> document. */
export function sanitizeSvg(svg: string): string {
  const m = svg.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error("no <svg> element in output");
  return m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/(href\s*=\s*)("(?!#)[^"]*"|'(?!#)[^']*')/gi, '$1"#"');
}

/** Counts drawable shapes in an SVG, used to check the translation against the params. */
export function countShapes(svg: string): number {
  return (svg.match(/<(ellipse|circle|rect|polygon|path)\b/gi) ?? []).length;
}
