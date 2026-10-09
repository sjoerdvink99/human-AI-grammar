// Deterministic SVG thumbnail of a PrimitiveModel (three-quarter view, painter's algorithm, convex hulls).
import type { Part, PrimitiveModel } from "./types.ts";

type P3 = [number, number, number];

function samplePoints(shape: Part["shape"]): P3[] {
  const pts: P3[] = [];
  const ring = (y: number, r: number, n = 16) => {
    for (let i = 0; i < n; i++) pts.push([Math.cos((i / n) * 2 * Math.PI) * r, y, Math.sin((i / n) * 2 * Math.PI) * r]);
  };
  if (shape === "box") for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) pts.push([x, y, z]);
  else if (shape === "sphere") for (let k = -3; k <= 3; k++) ring(0.5 * Math.sin((k / 3) * (Math.PI / 2)), 0.5 * Math.cos((k / 3) * (Math.PI / 2)), 12);
  else if (shape === "cylinder") { ring(-0.5, 0.5); ring(0.5, 0.5); }
  else if (shape === "cone") { ring(-0.5, 0.5); pts.push([0, 0.5, 0]); }
  else for (let i = 0; i < 16; i++) { // torus in x-y plane
    const a = (i / 16) * 2 * Math.PI;
    for (const r of [0.5, 0.3]) pts.push([Math.cos(a) * r, Math.sin(a) * r, 0]);
    pts.push([Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0.1], [Math.cos(a) * 0.4, Math.sin(a) * 0.4, -0.1]);
  }
  return pts;
}

function rotate([x, y, z]: P3, [rx, ry, rz]: P3): P3 {
  // Euler XYZ (three.js default): v' = Rx * Ry * Rz * v
  let c = Math.cos(rz), s = Math.sin(rz);
  [x, y] = [x * c - y * s, x * s + y * c];
  c = Math.cos(ry); s = Math.sin(ry);
  [x, z] = [x * c + z * s, -x * s + z * c];
  c = Math.cos(rx); s = Math.sin(rx);
  [y, z] = [y * c - z * s, y * s + z * c];
  return [x, y, z];
}

function hull(points: [number, number][]): [number, number][] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [], upper: [number, number][] = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  for (const p of pts.reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * f))).toString(16).padStart(2, "0");
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

export function modelThumbnailSvg(model: PrimitiveModel, size = 256): string {
  const view: P3 = [-0.45, -0.7, 0]; // camera rotation: yaw then pitch
  const polys = model.parts.map((part) => {
    const world = samplePoints(part.shape).map((v) => {
      const scaled: P3 = [v[0] * part.scale[0], v[1] * part.scale[1], v[2] * part.scale[2]];
      const r = rotate(scaled, part.rotation);
      const w: P3 = [r[0] + part.position[0], r[1] + part.position[1], r[2] + part.position[2]];
      // yaw around y, then pitch around x
      const yawed = rotate(w, [0, view[1], 0]);
      return rotate(yawed, [view[0] * -0.6, 0, 0]);
    });
    const depth = world.reduce((s, v) => s + v[2], 0) / world.length;
    return { part, depth, pts: hull(world.map((v) => [v[0], -v[1]] as [number, number])) };
  });
  const all = polys.flatMap((p) => p.pts);
  const minX = Math.min(...all.map((p) => p[0])), maxX = Math.max(...all.map((p) => p[0]));
  const minY = Math.min(...all.map((p) => p[1])), maxY = Math.max(...all.map((p) => p[1]));
  const span = Math.max(maxX - minX, maxY - minY) || 1;
  const k = (size * 0.8) / span;
  const ox = size / 2 - ((minX + maxX) / 2) * k, oy = size / 2 - ((minY + maxY) / 2) * k;
  const body = polys
    .sort((a, b) => a.depth - b.depth)
    .map(({ part, pts }) => {
      const d = pts.map((p) => `${(p[0] * k + ox).toFixed(1)},${(p[1] * k + oy).toFixed(1)}`).join(" ");
      return `<polygon points="${d}" fill="${part.color}" stroke="${shade(part.color, 0.6)}" stroke-width="1.5" stroke-linejoin="round"/>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><rect width="${size}" height="${size}" fill="#eef1f5"/>${body}</svg>`;
}
