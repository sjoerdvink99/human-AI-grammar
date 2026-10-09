// Deterministic scene renderer: [tool translate] spatial -> visual (r8, r12, r16, r17, r43 frames).
// Projects the 3D scene through the camera and paints faces back-to-front into an SVG.
import type { Camera, Rect, Scene, SceneObject, Stroke, Vec3, SpatialLabel } from './types';
import { escapeXml, toDataUrl } from './svg';

export const VIEW = 512;
const NEAR = 0.1;

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const rad = (d: number) => (d * Math.PI) / 180;

export interface CameraBasis {
  eye: Vec3;
  f: Vec3;
  r: Vec3;
  u: Vec3;
  focal: number;
  w: number;
  h: number;
}

export function cameraBasis(cam: Camera, w = VIEW, h = VIEW): CameraBasis {
  const az = rad(cam.azimuth);
  const el = rad(Math.max(-89, Math.min(89, cam.elevation)));
  const offset: Vec3 = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
  const eye = add(cam.target, mul(offset, cam.distance));
  const f = norm(sub(cam.target, eye));
  const r = norm(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  const focal = h / 2 / Math.tan(rad(cam.fov) / 2);
  return { eye, f, r, u, focal, w, h };
}

/** World point -> [screenX, screenY, depth]. */
export function project(b: CameraBasis, p: Vec3): [number, number, number] {
  const d = sub(p, b.eye);
  const x = dot(d, b.r), y = dot(d, b.u), z = dot(d, b.f);
  const zz = Math.max(z, NEAR);
  return [b.w / 2 + (x * b.focal) / zz, b.h / 2 - (y * b.focal) / zz, z];
}

/** Screen point -> intersection with the ground plane y=0, or null. */
export function pickGround(cam: Camera, sx: number, sy: number): Vec3 | null {
  const b = cameraBasis(cam);
  const xc = (sx - b.w / 2) / b.focal;
  const yc = -(sy - b.h / 2) / b.focal;
  const dir = norm(add(add(b.f, mul(b.r, xc)), mul(b.u, yc)));
  if (dir[1] >= -1e-6) return null;
  const t = -b.eye[1] / dir[1];
  return add(b.eye, mul(dir, t));
}

/** Corners of an object's bounding volume in world space, after rotation. */
export function objectCorners(o: SceneObject): Vec3[] {
  const [w, h, d] = o.size;
  const c = Math.cos(rad(o.rotationY)), s = Math.sin(rad(o.rotationY));
  const out: Vec3[] = [];
  for (const iy of [0, 1]) for (const ix of [-1, 1]) for (const iz of [-1, 1]) {
    const lx = (ix * w) / 2, lz = o.kind === 'billboard' ? 0 : (iz * d) / 2;
    out.push([o.position[0] + lx * c + lz * s, o.position[1] + iy * h, o.position[2] - lx * s + lz * c]);
  }
  return out;
}

function local(o: SceneObject, lx: number, ly: number, lz: number): Vec3 {
  const c = Math.cos(rad(o.rotationY)), s = Math.sin(rad(o.rotationY));
  return [o.position[0] + lx * c + lz * s, o.position[1] + ly, o.position[2] - lx * s + lz * c];
}

function shadeColor(hex: string, k: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex) ?? ['', '999999'];
  const n = parseInt(m[1], 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * k))));
  return '#' + ch.map((v) => v.toString(16).padStart(2, '0')).join('');
}

const LIGHT = norm([0.5, 1, 0.35]);

interface Face {
  objectId: string;
  label: string;
  pts: [number, number][];
  depth: number;
  shade: number;
  color: string;
  tex?: { url: string; u0: number; u1: number; flip?: boolean };
  circle?: { cx: number; cy: number; r: number };
}

export interface RenderOptions {
  width?: number;
  height?: number;
  /** r7 — crop to a frame of the 512×512 view; output is still width×height. */
  frame?: Rect;
  textures?: boolean;
  grid?: boolean;
  highlight?: string[];
  idPrefix?: string;
  background?: string;
}

function facesFor(o: SceneObject, b: CameraBasis, textures: boolean): Face[] {
  const faces: Face[] = [];
  const url = textures && o.texture ? toDataUrl(o.texture) : undefined;
  const [w, h, d] = o.size;
  const quad = (pts3: Vec3[], normal: Vec3, tex?: Face['tex'], twoSided = false) => {
    const fc = mul(pts3.reduce((a, p) => add(a, p), [0, 0, 0] as Vec3), 1 / pts3.length);
    let n = normal;
    let flip = false;
    if (dot(n, sub(b.eye, fc)) <= 0) {
      if (!twoSided) return;
      n = mul(n, -1);
      flip = true;
    }
    const pr = pts3.map((p) => project(b, p));
    if (pr.every((p) => p[2] < NEAR)) return;
    faces.push({
      objectId: o.id,
      label: o.name,
      pts: pr.map((p) => [p[0], p[1]]),
      depth: pr.reduce((a, p) => a + p[2], 0) / pr.length,
      shade: 0.55 + 0.45 * Math.max(0, dot(norm(n), LIGHT)),
      color: o.color,
      tex: tex ? { ...tex, flip } : undefined,
    });
  };
  const full = url ? { url, u0: 0, u1: 1 } : undefined;

  if (o.kind === 'box') {
    const C = (x: number, y: number, z: number) => local(o, (x * w) / 2, y * h, (z * d) / 2);
    const faceDefs: [Vec3[], Vec3][] = [
      [[C(-1, 1, 1), C(1, 1, 1), C(1, 0, 1), C(-1, 0, 1)], [0, 0, 1]],
      [[C(1, 1, 1), C(1, 1, -1), C(1, 0, -1), C(1, 0, 1)], [1, 0, 0]],
      [[C(1, 1, -1), C(-1, 1, -1), C(-1, 0, -1), C(1, 0, -1)], [0, 0, -1]],
      [[C(-1, 1, -1), C(-1, 1, 1), C(-1, 0, 1), C(-1, 0, -1)], [-1, 0, 0]],
      [[C(-1, 1, -1), C(1, 1, -1), C(1, 1, 1), C(-1, 1, 1)], [0, 1, 0]],
    ];
    for (const [pts, ln] of faceDefs) quad(pts, sub(local(o, ln[0], ln[1], ln[2]), local(o, 0, 0, 0)), full);
  } else if (o.kind === 'billboard') {
    const pts = [local(o, -w / 2, h, 0), local(o, w / 2, h, 0), local(o, w / 2, 0, 0), local(o, -w / 2, 0, 0)];
    quad(pts, sub(local(o, 0, 0, 1), local(o, 0, 0, 0)), full, true);
  } else if (o.kind === 'cylinder') {
    const n = 20;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const P = (a: number, y: number) => local(o, (Math.sin(a) * w) / 2, y, (Math.cos(a) * d) / 2);
      const am = (a0 + a1) / 2;
      const normal = sub(local(o, Math.sin(am), 0, Math.cos(am)), local(o, 0, 0, 0));
      quad([P(a0, h), P(a1, h), P(a1, 0), P(a0, 0)], normal, url ? { url, u0: i / n, u1: (i + 1) / n } : undefined);
    }
    const top: Vec3[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      top.push(local(o, (Math.sin(a) * w) / 2, h, (Math.cos(a) * d) / 2));
    }
    quad(top, [0, 1, 0]);
  } else if (o.kind === 'sphere') {
    const r = Math.max(w, h, d) / 2;
    const c = local(o, 0, h / 2, 0);
    const [cx, cy, z] = project(b, c);
    if (z > NEAR) {
      faces.push({
        objectId: o.id,
        label: o.name,
        pts: [],
        depth: z,
        shade: 1,
        color: o.color,
        circle: { cx, cy, r: (r * b.focal) / z },
        tex: full,
      });
    }
  }
  return faces;
}

function gridSvg(b: CameraBasis): string {
  const lines: string[] = [];
  const N = 10;
  for (let i = -N; i <= N; i++) {
    for (const [a, c] of [
      [[i, 0, -N], [i, 0, N]],
      [[-N, 0, i], [N, 0, i]],
    ] as [Vec3, Vec3][]) {
      // clip segment against near plane
      const za = dot(sub(a, b.eye), b.f), zc = dot(sub(c, b.eye), b.f);
      if (za < NEAR && zc < NEAR) continue;
      let p = a, q = c;
      if (za < NEAR) p = add(a, mul(sub(c, a), (NEAR - za) / (zc - za)));
      if (zc < NEAR) q = add(c, mul(sub(a, c), (NEAR - zc) / (za - zc)));
      const [x1, y1] = project(b, p), [x2, y2] = project(b, q);
      lines.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${i === 0 ? '#9aa4b2' : '#d5dae1'}" stroke-width="${i === 0 ? 1.2 : 0.7}"/>`);
    }
  }
  return `<g id="grid" data-label="ground grid">${lines.join('')}</g>`;
}

/** Render a scene from a camera into an SVG document. */
export function renderScene(scene: Scene, cam: Camera, opts: RenderOptions = {}): string {
  const W = opts.width ?? VIEW, H = opts.height ?? VIEW;
  const b = cameraBasis(cam);
  const P = opts.idPrefix ?? 'rs';
  const textures = opts.textures ?? true;
  const hl = new Set(opts.highlight ?? []);
  const faces = scene.objects.flatMap((o) => facesFor(o, b, textures));
  faces.sort((a, c) => c.depth - a.depth);
  const defs: string[] = [];
  const body: string[] = [];
  faces.forEach((f, i) => {
    const attrs = `data-object-id="${escapeXml(f.objectId)}" data-label="${escapeXml(f.label)}"`;
    const stroke = hl.has(f.objectId) ? 'stroke="#ff7a00" stroke-width="2.5"' : `stroke="${shadeColor(f.color, 0.6)}" stroke-width="0.6"`;
    if (f.circle) {
      const { cx, cy, r } = f.circle;
      const gid = `${P}g${i}`;
      defs.push(`<radialGradient id="${gid}" cx="0.35" cy="0.3" r="0.75"><stop offset="0" stop-color="${shadeColor(f.color, 1.25)}"/><stop offset="1" stop-color="${shadeColor(f.color, 0.55)}"/></radialGradient>`);
      if (f.tex) {
        const cid = `${P}c${i}`;
        defs.push(`<clipPath id="${cid}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>`);
        body.push(`<g ${attrs}><circle cx="${cx}" cy="${cy}" r="${r}" fill="${f.color}"/><image href="${f.tex.url}" x="${cx - r}" y="${cy - r}" width="${2 * r}" height="${2 * r}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${cid})"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${gid})" fill-opacity="0.35" ${stroke}/></g>`);
      } else {
        body.push(`<circle ${attrs} id="${P}f${i}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="url(#${gid})" ${stroke}/>`);
      }
      return;
    }
    const pts = f.pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    if (f.tex) {
      const cid = `${P}c${i}`;
      defs.push(`<clipPath id="${cid}"><polygon points="${pts}"/></clipPath>`);
      // affine map of the unit texture square onto the face: (0,0)->top-left, (1,0)->top-right, (0,1)->bottom-left
      const [p0, p1, p3] = f.tex.flip ? [f.pts[1], f.pts[0], f.pts[2]] : [f.pts[0], f.pts[1], f.pts[3]];
      const span = f.tex.u1 - f.tex.u0;
      const a = (p1[0] - p0[0]) / span, bb = (p1[1] - p0[1]) / span;
      const c = p3[0] - p0[0], d = p3[1] - p0[1];
      const e = p0[0] - f.tex.u0 * a, ff = p0[1] - f.tex.u0 * bb;
      body.push(`<g ${attrs} id="${P}f${i}"><polygon points="${pts}" fill="${shadeColor(f.color, f.shade)}"/><g clip-path="url(#${cid})"><image href="${f.tex.url}" x="0" y="0" width="1" height="1" preserveAspectRatio="none" transform="matrix(${a} ${bb} ${c} ${d} ${e} ${ff})"/></g><polygon points="${pts}" fill="#000" fill-opacity="${((1 - f.shade) * 0.8).toFixed(2)}" ${stroke}/></g>`);
    } else {
      body.push(`<polygon ${attrs} id="${P}f${i}" points="${pts}" fill="${shadeColor(f.color, f.shade)}" ${stroke}/>`);
    }
  });
  const fr = opts.frame;
  const vb = fr ? `${fr.x} ${fr.y} ${fr.w} ${fr.h}` : `0 0 ${VIEW} ${VIEW}`;
  const bg = opts.background ?? '#f4f6f9';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${W}" height="${H}" preserveAspectRatio="none"><defs>${defs.join('')}</defs><rect id="${P}bg" data-label="background" x="-2000" y="-2000" width="5000" height="5000" fill="${bg}"/>${opts.grid === false ? '' : gridSvg(b)}${body.join('')}</svg>`;
}

/** Automatic camera framing one object, for isolated renders (r12). */
export function objectCamera(o: SceneObject): Camera {
  const r = Math.max(...o.size);
  return {
    azimuth: 35 + (o.kind === 'billboard' ? -35 + o.rotationY : 0),
    elevation: 18,
    distance: r * 2.6 + 0.5,
    target: [o.position[0], o.position[1] + o.size[1] / 2, o.position[2]],
    fov: 45,
  };
}

/** r12 — isolated render of a single object (no textures, no grid). */
export function renderObject(o: SceneObject): string {
  return renderScene({ objects: [{ ...o, texture: undefined }] }, objectCamera(o), { textures: false, grid: false, idPrefix: 'ro', background: '#ffffff' });
}

/** r17 — sketch strokes as an SVG image. */
export function renderSketch(strokes: Stroke[]): string {
  const paths = strokes
    .filter((s) => s.length > 1)
    .map((s, i) => `<polyline id="stroke${i}" data-label="sketch stroke" points="${s.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}" fill="none" stroke="#111" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW} ${VIEW}" width="${VIEW}" height="${VIEW}"><rect x="0" y="0" width="${VIEW}" height="${VIEW}" fill="#fff"/>${paths.join('')}</svg>`;
}

/** Overlay of r34 labels (used for display and as model context). */
export function renderLabels(labels: SpatialLabel[]): string {
  return labels
    .map((l) => `<g data-label-id="${escapeXml(l.id)}"><rect x="${l.rect.x}" y="${l.rect.y}" width="${l.rect.w}" height="${l.rect.h}" fill="rgba(80,120,255,0.12)" stroke="#3b5bdb" stroke-dasharray="5 3"/><text x="${l.rect.x + 4}" y="${l.rect.y + 15}" font-size="13" font-family="sans-serif" fill="#1d3aa8">${escapeXml(l.text)}</text></g>`)
    .join('');
}
