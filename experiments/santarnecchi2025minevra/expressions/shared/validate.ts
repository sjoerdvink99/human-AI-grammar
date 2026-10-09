// Validation of generative outputs (the design's `~` steps): images (SVG) and generated_model (primitives).
import { SHAPES, type Part, type PrimitiveModel, type Shape, type Vec3 } from "./types.ts";

export const MAX_PARTS = 80;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function num(x: unknown, fallback: number): number {
  const n = typeof x === "string" ? parseFloat(x) : (x as number);
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
}

function vec(x: unknown, fallback: number, lo: number, hi: number): Vec3 {
  const a = Array.isArray(x) ? x : typeof x === "number" ? [x, x, x] : [];
  return [0, 1, 2].map((i) => clamp(num(a[i], fallback), lo, hi)) as Vec3;
}

const SHAPE_ALIASES: Record<string, Shape> = {
  cube: "box", cuboid: "box", ball: "sphere", ellipsoid: "sphere", cylinder: "cylinder", tube: "cylinder",
  cone: "cone", pyramid: "cone", ring: "torus", donut: "torus",
};

function color(x: unknown): string {
  if (typeof x !== "string") return "#9a9a9a";
  const s = x.trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) return ("#" + [...s.slice(1)].map((c) => c + c).join("")).toLowerCase();
  return "#9a9a9a";
}

/**
 * Validate and normalise a generated model: known shapes only, finite clamped numbers, hex colours,
 * at most MAX_PARTS parts. Throws if nothing usable remains.
 */
export function validatePrimitiveModel(raw: unknown): PrimitiveModel {
  if (!raw || typeof raw !== "object") throw new Error("model is not an object");
  const r = raw as { name?: unknown; parts?: unknown };
  if (!Array.isArray(r.parts)) throw new Error("model has no parts array");
  const parts: Part[] = [];
  for (const p of r.parts.slice(0, MAX_PARTS)) {
    if (!p || typeof p !== "object") continue;
    const q = p as Record<string, unknown>;
    const s = String(q.shape ?? "").toLowerCase();
    const shape = (SHAPES as readonly string[]).includes(s) ? (s as Shape) : SHAPE_ALIASES[s];
    if (!shape) continue;
    parts.push({
      shape,
      position: vec(q.position, 0, -10, 10),
      rotation: vec(q.rotation, 0, -Math.PI * 2, Math.PI * 2),
      scale: vec(q.scale, 0.2, 0.001, 10),
      color: color(q.color),
    });
  }
  if (parts.length === 0) throw new Error("model has no valid parts");
  const name = typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 60) : "object";
  return { name, parts };
}

/**
 * Validate a generated SVG and remove anything active. SVGs are shown through <img> data URLs,
 * which never run scripts, but we still strip scripts, event handlers and external references.
 */
export function sanitizeSvg(raw: unknown): string {
  if (typeof raw !== "string") throw new Error("svg is not a string");
  const start = raw.indexOf("<svg");
  const end = raw.lastIndexOf("</svg>");
  if (start < 0 || end < start) throw new Error("no <svg> element");
  let svg = raw.slice(start, end + 6);
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/(href\s*=\s*)("|')(?!#)[^"']*\2/gi, '$1"#"');
  if (!/xmlns=/.test(svg.slice(0, 300))) svg = svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  if (svg.length > 60000) throw new Error("svg too large");
  return svg;
}

/** Pull the first JSON object out of model text (handles ```json fences and prose around it). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("no JSON object in model output");
  return JSON.parse(body.slice(start, end + 1));
}
