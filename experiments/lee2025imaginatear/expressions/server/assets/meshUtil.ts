import type { Mesh, Part, Vec3 } from "../../shared/types.ts";

function halfExtents(p: Part): Vec3 {
  const s = p.size;
  let he: Vec3;
  switch (p.shape) {
    case "box": he = [s[0] / 2, (s[1] ?? s[0]) / 2, (s[2] ?? s[0]) / 2]; break;
    case "sphere": he = [s[0], s[0], s[0]]; break;
    case "cylinder": { const r = Math.max(s[0], s[1] ?? s[0]); he = [r, (s[2] ?? s[0]) / 2, r]; break; }
    case "cone": he = [s[0], (s[1] ?? s[0]) / 2, s[0]]; break;
    case "torus": he = [s[0] + (s[1] ?? 0.1), s[0] + (s[1] ?? 0.1), s[1] ?? 0.1]; break;
    case "capsule": he = [s[0], (s[1] ?? 0) / 2 + s[0], s[0]]; break;
  }
  if (p.rotation.every((r) => Math.abs(r) < 1e-6)) return he;
  // rotated AABB: e_i = Σ_j |R_ij| · he_j, R = Rx·Ry·Rz (three.js Euler "XYZ")
  const [a, b, c] = p.rotation.map((d) => (d * Math.PI) / 180);
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  const R = [
    [cb * cc, -cb * sc, sb],
    [ca * sc + sa * sb * cc, ca * cc - sa * sb * sc, -sa * cb],
    [sa * sc - ca * sb * cc, sa * cc + ca * sb * sc, ca * cb],
  ];
  return R.map((row) => row.reduce((s, v, j) => s + Math.abs(v) * he[j], 0)) as Vec3;
}

export function meshBounds(parts: Part[]): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    const he = halfExtents(p);
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a], p.position[a] - he[a]);
      max[a] = Math.max(max[a], p.position[a] + he[a]);
    }
  }
  return { min, max };
}

/** Validate/normalise a mesh: base at y = 0, centred on x/z, bounded size. */
export function normaliseMesh(m: { name: string; parts: Part[] }, extra: Omit<Mesh, "name" | "parts" | "min" | "max">): Mesh {
  const b = meshBounds(m.parts);
  const off: Vec3 = [-(b.min[0] + b.max[0]) / 2, -b.min[1], -(b.min[2] + b.max[2]) / 2];
  let parts = m.parts.map((p) => ({ ...p, position: [p.position[0] + off[0], p.position[1] + off[1], p.position[2] + off[2]] as Vec3 }));
  let size = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
  if (size > 12) {
    // implausibly large for an AR asset: shrink to 4 m
    const f = 4 / size;
    parts = parts.map((p) => ({ ...p, size: p.size.map((s) => s * f), position: p.position.map((v) => v * f) as Vec3 }));
    size = 4;
  }
  const nb = meshBounds(parts);
  return { ...extra, name: m.name, parts, min: nb.min, max: nb.max };
}
