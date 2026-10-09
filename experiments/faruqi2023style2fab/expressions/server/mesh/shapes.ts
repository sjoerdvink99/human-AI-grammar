// Procedural, part-annotated shapes. Used for (a) built-in sample meshes (mesh_1) and
// (b) generating the default labeled_examples collection from known parts.
import type { Label } from '../../shared/types.ts';

export class ShapeBuilder {
  positions: number[] = [];
  indices: number[] = [];
  faceAttr: number[] = [];
  parts: { name: string; label: Label }[] = [];

  part(name: string, label: Label) {
    this.parts.push({ name, label });
    return this.parts.length - 1;
  }

  private shellStart = 0;
  private beginShell() {
    this.shellStart = this.indices.length;
  }
  /** Flip the current closed shell if its signed volume is negative (normals inward). */
  private endShell() {
    const p = this.positions, idx = this.indices;
    let vol = 0;
    for (let i = this.shellStart; i < idx.length; i += 3) {
      const a = 3 * idx[i], b = 3 * idx[i + 1], c = 3 * idx[i + 2];
      vol += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
    }
    if (vol < 0) for (let i = this.shellStart; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  }

  private grid(nu: number, nv: number, closedU: boolean, at: (i: number, j: number) => [number, number, number], partOf: (i: number, j: number) => number) {
    const base = this.positions.length / 3;
    const cols = closedU ? nu : nu + 1;
    for (let j = 0; j <= nv; j++) for (let i = 0; i < cols; i++) this.positions.push(...at(i, j));
    const id = (i: number, j: number) => base + j * cols + (closedU ? i % nu : i);
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = id(i, j), b = id(i, j + 1), c = id(i + 1, j + 1), d = id(i + 1, j);
        this.indices.push(a, b, c, a, c, d);
        const part = partOf(i, j);
        this.faceAttr.push(part, part);
      }
    }
  }

  /** Surface of revolution around y. profile[i] = [r, y]; segPart[i] = part of segment i→i+1. */
  lathe(profile: [number, number][], segPart: number[], radial = 64, center: [number, number, number] = [0, 0, 0], subdivisions = 3) {
    // densify profile so parts have enough rows
    const pts: [number, number][] = [];
    const parts: number[] = [];
    for (let i = 0; i < profile.length - 1; i++) {
      for (let s = 0; s < subdivisions; s++) {
        const t = s / subdivisions;
        pts.push([profile[i][0] * (1 - t) + profile[i + 1][0] * t, profile[i][1] * (1 - t) + profile[i + 1][1] * t]);
        parts.push(segPart[i]);
      }
    }
    pts.push(profile[profile.length - 1]);
    this.beginShell();
    this.grid(
      radial,
      pts.length - 1,
      true,
      (i, j) => {
        const th = (2 * Math.PI * i) / radial;
        const [r, y] = pts[j];
        return [center[0] + r * Math.cos(th), center[1] + y, center[2] + r * Math.sin(th)];
      },
      (_i, j) => parts[j],
    );
    this.endShell();
  }

  torus(R: number, r: number, center: [number, number, number], part: number, arc = 2 * Math.PI, startAngle = 0, nu = 48, nv = 20) {
    this.beginShell();
    this.grid(
      nv,
      nu,
      true,
      (i, j) => {
        const v = (2 * Math.PI * i) / nv;
        const u = startAngle + (arc * j) / nu;
        const rr = R + r * Math.cos(v);
        return [center[0] + rr * Math.cos(u), center[1] + rr * Math.sin(u), center[2] + r * Math.sin(v)];
      },
      () => part,
    );
    this.endShell();
  }

  sphere(R: number, center: [number, number, number], part: number, bumpiness = 0, seed = 1, nu = 48, nv = 32) {
    this.beginShell();
    this.grid(
      nu,
      nv,
      true,
      (i, j) => {
        const th = (2 * Math.PI * i) / nu;
        const ph = (Math.PI * j) / nv;
        const bump = bumpiness * (Math.sin(3 * th + seed) * Math.sin(2 * ph) + 0.5 * Math.sin(5 * ph + seed * 2) * Math.cos(2 * th));
        const rr = R * (1 + (j === 0 || j === nv ? 0 : bump));
        return [center[0] + rr * Math.sin(ph) * Math.cos(th), center[1] + rr * Math.cos(ph), center[2] + rr * Math.sin(ph) * Math.sin(th)];
      },
      () => part,
    );
    this.endShell();
  }

  /** Axis-aligned box, optionally rotated about the x axis by `tilt` around its own min-y edge. */
  box(size: [number, number, number], min: [number, number, number], part: number, tilt = 0, n = 6) {
    const [sx, sy, sz] = size;
    const rot = (x: number, y: number, z: number): [number, number, number] => {
      const cy = Math.cos(tilt), sn = Math.sin(tilt);
      const yy = y * cy - z * sn, zz = y * sn + z * cy;
      return [min[0] + x, min[1] + yy, min[2] + zz];
    };
    this.beginShell();
    const faces: ((u: number, v: number) => [number, number, number])[] = [
      (u, v) => [u * sx, v * sy, 0],
      (u, v) => [v * sx, u * sy, sz],
      (u, v) => [0, u * sy, v * sz],
      (u, v) => [sx, v * sy, u * sz],
      (u, v) => [v * sx, 0, u * sz],
      (u, v) => [u * sx, sy, v * sz],
    ];
    for (const f of faces) {
      const base = this.positions.length / 3;
      for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) this.positions.push(...rot(...f(i / n, j / n)));
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const a = base + j * (n + 1) + i, b = a + 1, c = a + n + 2, d = a + n + 1;
        this.indices.push(a, b, c, a, c, d);
        this.faceAttr.push(part, part);
      }
    }
    // each face of the box is oriented independently; fix by per-face outward test against box centre
    const start = this.indices.length - faces.length * n * n * 6;
    const centre = rot(sx / 2, sy / 2, sz / 2);
    const p = this.positions;
    for (let t = start; t < this.indices.length; t += 3) {
      const [a, b, c] = [3 * this.indices[t], 3 * this.indices[t + 1], 3 * this.indices[t + 2]];
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const dot = nx * (p[a] - centre[0]) + ny * (p[a + 1] - centre[1]) + nz * (p[a + 2] - centre[2]);
      if (dot < 0) [this.indices[t + 1], this.indices[t + 2]] = [this.indices[t + 2], this.indices[t + 1]];
    }
  }
}

type Gen = (t: number) => ShapeBuilder;

const vase: Gen = (t) => {
  const b = new ShapeBuilder();
  const bottom = b.part('base', 'functional'), outer = b.part('decorative body', 'aesthetic'), rim = b.part('rim', 'functional'), inner = b.part('interior', 'functional');
  const R0 = 0.28 + 0.08 * t, H = 1.1 + 0.4 * t, wall = 0.04, bulge = 0.18 + 0.1 * t, top = 0.2 + 0.05 * t;
  const N = 12;
  const outerPts: [number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const y = (H * i) / N;
    const s = y / H;
    outerPts.push([R0 * (1 - s) + top * s + bulge * Math.sin(Math.PI * s * 0.9), y]);
  }
  const innerPts: [number, number][] = outerPts.slice(1).reverse().map(([r, y]) => [r - wall, y]);
  const floor = 0.08;
  innerPts[innerPts.length - 1][1] = Math.max(innerPts[innerPts.length - 1][1], floor);
  const profile: [number, number][] = [[0, 0], ...outerPts, ...innerPts, [0, floor]];
  const parts = [bottom, ...outerPts.slice(1).map(() => outer), rim, ...innerPts.slice(1).map(() => inner), inner];
  b.lathe(profile, parts.slice(0, profile.length - 1), 64, [0, 0, 0], 2);
  return b;
};

const mug: Gen = (t) => {
  const b = new ShapeBuilder();
  const bottom = b.part('base', 'functional'), body = b.part('outer wall', 'aesthetic'), rim = b.part('rim', 'functional'), inner = b.part('interior', 'functional'), handle = b.part('handle', 'functional');
  const R = 0.4 + 0.08 * t, H = 0.9 + 0.2 * t, w = 0.05;
  b.lathe(
    [[0, 0], [R, 0], [R, H * 0.5], [R, H], [R - w, H], [R - w, H * 0.5], [R - w, 0.08], [0, 0.08]],
    [bottom, body, body, rim, inner, inner, inner],
    64, [0, 0, 0], 4,
  );
  b.torus(0.24 + 0.04 * t, 0.05, [R + 0.02, H * 0.5, 0], handle, Math.PI * 1.3, -Math.PI * 0.65);
  return b;
};

const bowl: Gen = (t) => {
  const b = new ShapeBuilder();
  const foot = b.part('foot', 'functional'), outer = b.part('outer shell', 'aesthetic'), rim = b.part('rim', 'functional'), inner = b.part('interior', 'functional');
  const R = 0.7 + 0.1 * t, rf = 0.3, hf = 0.06, H = 0.5 + 0.1 * t, w = 0.05;
  const outerPts: [number, number][] = [];
  const N = 10;
  for (let i = 1; i <= N; i++) {
    const a = (i / N) * (Math.PI / 2);
    outerPts.push([rf + (R - rf) * Math.sin(a), hf + H * (1 - Math.cos(a))]);
  }
  const innerPts = outerPts.slice().reverse().slice(1).map(([r, y]) => [Math.max(0.01, r - w), y + w] as [number, number]);
  const profile: [number, number][] = [[0, 0], [rf, 0], [rf, hf], ...outerPts, [R - w, hf + H], ...innerPts, [0, hf + w]];
  const parts = [foot, foot, ...outerPts.map(() => outer), rim, ...innerPts.map(() => inner), inner].slice(0, profile.length - 1);
  parts[2] = outer;
  b.lathe(profile, parts, 64, [0, 0, 0], 2);
  return b;
};

const ornament: Gen = (t) => {
  const b = new ShapeBuilder();
  const base = b.part('flat base', 'functional'), body = b.part('ornamental body', 'aesthetic');
  const R = 0.5 + 0.1 * t;
  const pts: [number, number][] = [[0, 0], [R * 0.35, 0]];
  const N = 14;
  for (let i = 1; i <= N; i++) {
    const a = -Math.PI / 2 + Math.asin(0.35) + (i / N) * (Math.PI - Math.asin(0.35));
    pts.push([Math.max(0, R * Math.cos(a) * (1 + 0.1 * t * Math.sin(4 * a))), R * (1 + Math.sin(a)) - R * (1 - Math.sqrt(1 - 0.35 ** 2))]);
  }
  pts[pts.length - 1][0] = 0;
  b.lathe(pts, [base, ...pts.slice(2).map(() => body)], 64);
  return b;
};

const boxWithKnob: Gen = (t) => {
  const b = new ShapeBuilder();
  const box = b.part('box', 'functional'), knob = b.part('decorative knob', 'aesthetic');
  const s = 0.8 + 0.2 * t, h = 0.4 + 0.2 * t;
  b.box([s, h, s], [-s / 2, 0, -s / 2], box);
  b.sphere(0.12 + 0.04 * t, [0, h + 0.08, 0], knob, 0.05, 3);
  return b;
};

const figurine: Gen = (t) => {
  const b = new ShapeBuilder();
  const plinthBottom = b.part('plinth bottom', 'functional'), plinth = b.part('plinth side', 'functional'), plinthTop = b.part('plinth top', 'functional'), figure = b.part('sculpted figure', 'aesthetic');
  const R = 0.45 + 0.05 * t, h = 0.12;
  b.lathe([[0, 0], [R, 0], [R, h], [0, h]], [plinthBottom, plinth, plinthTop], 64, [0, 0, 0], 3);
  b.sphere(0.32 + 0.05 * t, [0, h + 0.3, 0], figure, 0.15 + 0.1 * t, 1 + t * 5);
  return b;
};

const phoneStand: Gen = (t) => {
  const b = new ShapeBuilder();
  const base = b.part('base plate', 'functional'), back = b.part('back rest', 'functional'), lip = b.part('front lip', 'functional');
  const w = 0.7 + 0.1 * t;
  b.box([w, 0.06, 0.7], [-w / 2, 0, -0.35], base);
  b.box([w, 0.8 + 0.1 * t, 0.06], [-w / 2, 0.04, 0.2], back, -0.35);
  b.box([w, 0.12, 0.06], [-w / 2, 0.04, -0.3], lip);
  return b;
};

const wallHook: Gen = (t) => {
  const b = new ShapeBuilder();
  const plate = b.part('mounting plate', 'functional'), hook = b.part('hook arm', 'functional'), crest = b.part('ornamental crest', 'aesthetic');
  b.box([0.5, 0.9, 0.06], [-0.25, 0, -0.03], plate);
  b.torus(0.15, 0.04, [0, 0.25, 0.18], hook, Math.PI * 1.2, Math.PI * 0.9);
  b.sphere(0.16 + 0.03 * t, [0, 0.75, 0.08], crest, 0.2, 2 + t);
  return b;
};

export const GENERATORS: Record<string, Gen> = { vase, mug, bowl, ornament, 'box with knob': boxWithKnob, figurine, 'phone stand': phoneStand, 'wall hook': wallHook };

/** Built-in sample meshes the user can load (variants not used for the example set). */
export const SAMPLES: Record<string, () => ShapeBuilder> = {
  vase: () => vase(0.62),
  mug: () => mug(0.55),
  bowl: () => bowl(0.4),
  figurine: () => figurine(0.7),
  'phone stand': () => phoneStand(0.3),
  'wall hook': () => wallHook(0.5),
};
