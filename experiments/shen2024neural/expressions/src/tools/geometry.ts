// Deterministic spatial tools: placing strokes on canvases, rendering canvases and camera views to SVG.
import * as THREE from 'three';
import type { Billboard, CameraView, Canvas3D, PlacedStroke, Pt, Scene, ScenePoint, Stroke2D, Vec3 } from '../state/types';

const v3 = (a: Vec3) => new THREE.Vector3(a[0], a[1], a[2]);
const arr = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z];

export function canvasMatrix(c: Canvas3D): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...c.rotation));
  return new THREE.Matrix4().compose(v3(c.position), q, new THREE.Vector3(1, 1, 1));
}

/** canvas uv (0..1, v down) -> world point, optionally offset along the canvas normal */
export function uvToWorld(c: Canvas3D, u: number, v: number, offset = 0): THREE.Vector3 {
  return new THREE.Vector3((u - 0.5) * c.size, (0.5 - v) * c.size, offset).applyMatrix4(canvasMatrix(c));
}

/** P1 [tool translate]: sketch_1 + stroke_1 + target_canvas_1 -> scene_3 + sketch_2 */
export function placeStrokes(scene: Scene, sketch: Stroke2D[], strokeIds: string[], canvasId: string) {
  const chosen = sketch.filter((s) => strokeIds.includes(s.id));
  const placed: PlacedStroke[] = chosen.map((s) => ({
    id: `ps_${s.id}`,
    canvasId,
    points: s.points.map(([x, y]) => [x, y] as Pt),
    color: s.color,
    width: s.width,
  }));
  const kept = scene.strokes.filter((p) => !placed.some((n) => n.id === p.id));
  return {
    scene: { ...scene, strokes: [...kept, ...placed] },
    sketch: sketch.map((s) => (strokeIds.includes(s.id) ? { ...s, placedOn: canvasId } : s)),
  };
}

/** Rotation (Euler XYZ) for a plane at `pos` whose front faces `eye`, kept upright. */
export function facingRotation(pos: THREE.Vector3, eye: THREE.Vector3, upright = true): Vec3 {
  const m = new THREE.Matrix4();
  const target = eye.clone();
  if (upright) target.y = pos.y;
  if (target.distanceTo(pos) < 1e-6) target.z += 1;
  // Object3D.lookAt for non-cameras points +Z toward the target
  m.lookAt(target, pos, new THREE.Vector3(0, 1, 0));
  const e = new THREE.Euler().setFromRotationMatrix(m);
  return [e.x, e.y, e.z];
}

/** New canvas `dist` in front of the camera, facing it. */
export function canvasInFront(view: CameraView, name: string, dist = 4, size?: number, overlay = false): Canvas3D {
  const eye = v3(view.position);
  const dir = v3(view.target).sub(eye).normalize();
  const pos = eye.clone().addScaledVector(dir, dist);
  const fullSize = 2 * dist * Math.tan(THREE.MathUtils.degToRad(view.fov) / 2);
  return {
    id: `c_${Math.random().toString(36).slice(2, 9)}`,
    name,
    position: arr(pos),
    rotation: facingRotation(pos, eye, !overlay),
    size: size ?? (overlay ? fullSize : 2),
    overlay,
  };
}

/** P6 / P8 [tool translate]: place an image as a billboard standing on a picked point, facing the viewer. */
export function billboardAt(target: ScenePoint, svg: string, label: string, aspect: number, height: number, source: Billboard['source']): Billboard {
  const base = v3(target.point);
  const width = height * aspect;
  const centre = base.clone().add(new THREE.Vector3(0, height / 2, 0)).addScaledVector(v3(target.normal), 0.01);
  return {
    id: `b_${Math.random().toString(36).slice(2, 9)}`,
    label,
    svg,
    position: arr(centre),
    rotation: facingRotation(centre, v3(target.eye)),
    width,
    height,
    source,
  };
}

/** P7 [tool translate]: place an image segment on a canvas at its image-space box (512 px canvas image). */
export function billboardOnCanvas(c: Canvas3D, svg: string, label: string, box: { x: number; y: number; w: number; h: number }, order: number): Billboard {
  const u = (box.x + box.w / 2) / 512, v = (box.y + box.h / 2) / 512;
  const centre = uvToWorld(c, u, v, 0.02 + order * 0.005);
  return {
    id: `b_${Math.random().toString(36).slice(2, 9)}`,
    label,
    svg,
    position: arr(centre),
    rotation: [...c.rotation] as Vec3,
    width: (box.w / 512) * c.size,
    height: (box.h / 512) * c.size,
    source: 'P7',
  };
}

const esc = (s: string) => s.replace(/[<>&"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[ch]!));

function polyline(points: Pt[], color: string, width: number) {
  const d = points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  return `<path d="${d}" fill="none" stroke="${esc(color)}" stroke-width="${width.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

/** P3 [tool translate]: scene_3 + sketch_2 + canvas_selection_1 -> canvas_render_1 (SVG of the canvas's strokes). */
export function renderCanvasSvg(scene: Scene, canvasId: string, size = 512): string {
  const strokes = scene.strokes.filter((s) => s.canvasId === canvasId && !s.hidden);
  const body = strokes
    .map((s) => polyline(s.points.map(([u, v]) => [u * size, v * size]), s.color, s.width * (size / 512)))
    .join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">\n<rect width="${size}" height="${size}" fill="#ffffff"/>\n${body}\n</svg>`;
}

/** Re-namespace ids in an embedded SVG so several can live in one document. */
export function prefixIds(svg: string, prefix: string): string {
  return svg
    .replace(/\bid="([^"]+)"/g, `id="${prefix}$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#${prefix}$1)`)
    .replace(/href="#([^"]+)"/g, `href="#${prefix}$1"`);
}

export function innerSvg(svg: string): { viewBox: string; inner: string } {
  const open = svg.match(/<svg[^>]*>/i);
  const vb = open?.[0].match(/viewBox="([^"]+)"/i)?.[1];
  const w = open?.[0].match(/\bwidth="([\d.]+)/i)?.[1];
  const h = open?.[0].match(/\bheight="([\d.]+)/i)?.[1];
  const start = (open?.index ?? 0) + (open?.[0].length ?? 0);
  const end = svg.toLowerCase().lastIndexOf('</svg>');
  return { viewBox: vb ?? `0 0 ${w ?? 512} ${h ?? 512}`, inner: svg.slice(start, end < 0 ? undefined : end) };
}

export function makeCamera(view: CameraView, aspect = 1): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(view.fov, aspect, 0.05, 2000);
  cam.position.copy(v3(view.position));
  cam.lookAt(v3(view.target));
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return cam;
}

interface Item { depth: number; svg: string }

/**
 * P4 / P5 [tool translate]: scene + camera_view -> view_render (SVG projection of the scene from that camera).
 * Strokes become projected polylines, billboards become affinely-transformed embedded SVGs, the ground is a grid.
 */
export function renderViewSvg(scene: Scene, view: CameraView, opts: { size?: number; exclude?: string[]; grid?: boolean } = {}): string {
  const size = opts.size ?? 512;
  const exclude = new Set(opts.exclude ?? []);
  const cam = makeCamera(view, 1);
  const viewM = cam.matrixWorldInverse;
  const near = 0.1;
  const focal = size / 2 / Math.tan(THREE.MathUtils.degToRad(view.fov) / 2);
  const toCam = (p: THREE.Vector3) => p.clone().applyMatrix4(viewM);
  const camToPx = (c: THREE.Vector3): Pt => [size / 2 + (c.x / -c.z) * focal, size / 2 - (c.y / -c.z) * focal];

  // clip a polyline (camera space) against the near plane, returning visible runs in pixels
  const clipRuns = (pts: THREE.Vector3[]): Pt[][] => {
    const runs: Pt[][] = [];
    let cur: Pt[] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const inside = p.z < -near;
      if (i > 0) {
        const q = pts[i - 1];
        const qIn = q.z < -near;
        if (inside !== qIn) {
          const t = (-near - q.z) / (p.z - q.z);
          const x = q.clone().lerp(p, t);
          cur.push(camToPx(x));
          if (!inside) { runs.push(cur); cur = []; }
        }
      }
      if (inside) cur.push(camToPx(p));
    }
    if (cur.length) runs.push(cur);
    return runs.filter((r) => r.length > 1);
  };

  const items: Item[] = [];

  if (opts.grid !== false) {
    const lines: string[] = [];
    for (let i = -20; i <= 20; i += 2) {
      for (const seg of [[new THREE.Vector3(i, 0, -20), new THREE.Vector3(i, 0, 20)], [new THREE.Vector3(-20, 0, i), new THREE.Vector3(20, 0, i)]]) {
        const pts: THREE.Vector3[] = [];
        for (let t = 0; t <= 20; t++) pts.push(toCam(seg[0].clone().lerp(seg[1], t / 20)));
        for (const run of clipRuns(pts)) lines.push(polyline(run, '#c9cdd4', 1));
      }
    }
    items.push({ depth: Infinity, svg: `<g id="ground_grid">${lines.join('')}</g>` });
  }

  const canvases = new Map(scene.canvases.map((c) => [c.id, c]));
  for (const s of scene.strokes) {
    const c = canvases.get(s.canvasId);
    if (!c || s.hidden || exclude.has(c.id)) continue;
    const camPts = s.points.map(([u, v]) => toCam(uvToWorld(c, u, v)));
    const depth = camPts.reduce((a, p) => a - p.z, 0) / camPts.length;
    if (depth <= near) continue;
    const width = Math.max(0.6, ((s.width / 512) * c.size * focal) / depth);
    for (const run of clipRuns(camPts)) items.push({ depth, svg: polyline(run, s.color, width) });
  }

  scene.billboards.forEach((b, i) => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...b.rotation));
    const corner = (x: number, y: number) =>
      toCam(new THREE.Vector3(x * b.width, y * b.height, 0).applyQuaternion(q).add(v3(b.position)));
    const tl = corner(-0.5, 0.5), tr = corner(0.5, 0.5), bl = corner(-0.5, -0.5);
    if (tl.z >= -near || tr.z >= -near || bl.z >= -near) return; // skip partially-behind billboards
    const [p0, p1, p3] = [camToPx(tl), camToPx(tr), camToPx(bl)];
    const { viewBox, inner } = innerSvg(prefixIds(b.svg, `b${i}_`));
    const depth = -toCam(v3(b.position)).z;
    items.push({
      depth,
      svg: `<g id="${esc(b.label.replace(/\s+/g, '_'))}" transform="matrix(${[p1[0] - p0[0], p1[1] - p0[1], p3[0] - p0[0], p3[1] - p0[1], p0[0], p0[1]].map((n) => n.toFixed(2)).join(' ')})"><svg width="1" height="1" viewBox="${viewBox}" preserveAspectRatio="none" overflow="hidden">${inner}</svg></g>`,
    });
  });

  items.sort((a, b) => b.depth - a.depth);
  const bg = scene.sky
    ? `<defs><linearGradient id="bgsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9cc3e6"/><stop offset="1" stop-color="#eef3f8"/></linearGradient></defs><rect width="${size}" height="${size}" fill="url(#bgsky)"/>`
    : `<rect width="${size}" height="${size}" fill="#ffffff"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">\n${bg}\n${items.map((i) => i.svg).join('\n')}\n</svg>`;
}
