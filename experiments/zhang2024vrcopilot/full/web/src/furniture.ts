// Procedural 3D furniture models (the "VR authoring application" tool's asset library).
// Every model is built in local space: footprint centred on the origin, floor at y=0, front facing +z.
import * as THREE from 'three';
import type { FurnitureSpec, Style } from '../../shared/types.ts';

const matCache = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: string | number, rough = 0.7, metal = 0) {
  const key = `${color}|${rough}|${metal}`;
  let m = matCache.get(key);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }); matCache.set(key, m); }
  return m;
}

const WOOD: Record<Style, string> = {
  modern: '#2b2b2b', classic: '#5a3825', scandinavian: '#d8b98c', industrial: '#1d1d1d', rustic: '#7a5230', minimal: '#e6e2da',
};
const legMat = (style: Style) => (style === 'modern' || style === 'industrial' ? mat(WOOD[style], 0.4, 0.6) : mat(WOOD[style], 0.8));
const legThickness = (style: Style) => ({ modern: 0.025, classic: 0.05, scandinavian: 0.035, industrial: 0.03, rustic: 0.07, minimal: 0.03 })[style];

function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, 0.005), Math.max(h, 0.005), Math.max(d, 0.005)), m);
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}
function cyl(rTop: number, rBot: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, seg = 16) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), m);
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = true;
  return mesh;
}
function legs(g: THREE.Group, w: number, d: number, h: number, style: Style, inset = 0.04) {
  if (style === 'minimal') return; // plinth-style: no legs
  const t = legThickness(style);
  const m = legMat(style);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (w / 2 - inset - t / 2), z = sz * (d / 2 - inset - t / 2);
    g.add(style === 'scandinavian' || style === 'classic' ? cyl(t / 2, t / 3, h, m, x, 0, z, 8) : box(t, h, t, m, x, 0, z));
  }
}
const lighten = (hex: string, f: number) => '#' + new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), f).getHexString();
const darken = (hex: string, f: number) => '#' + new THREE.Color(hex).lerp(new THREE.Color('#000000'), f).getHexString();

export function buildFurniture(spec: FurnitureSpec): THREE.Group {
  const g = new THREE.Group();
  const { w, d, h } = spec.size;
  const style = spec.style;
  const body = mat(spec.color, 0.8);
  const accent = mat(darken(spec.color, 0.25), 0.7);
  const legH = style === 'minimal' ? 0 : Math.min(0.15, h * 0.2);
  const plinth = style === 'minimal' ? 0.04 : 0;

  switch (spec.category) {
    case 'bed': {
      const frameH = h * 0.35;
      legs(g, w, d, legH, style);
      if (plinth) g.add(box(w * 0.95, legH + 0.08, d * 0.95, mat(WOOD.minimal)));
      g.add(box(w, frameH - legH, d, accent, 0, legH));
      g.add(box(w * 0.96, h * 0.18, d * 0.92, mat('#f3f1ec', 0.9), 0, frameH, 0.02));
      g.add(box(w, h, 0.08, body, 0, 0, -d / 2 + 0.04)); // headboard
      for (const sx of [-1, 1]) g.add(box(w * 0.38, 0.12, 0.35, mat('#ffffff', 0.9), sx * w * 0.22, frameH + h * 0.18, -d / 2 + 0.3));
      g.add(box(w * 0.97, 0.04, d * 0.55, mat(lighten(spec.color, 0.3), 0.9), 0, frameH + h * 0.18, d * 0.2)); // blanket
      break;
    }
    case 'nightstand': case 'dresser': case 'cabinet': {
      legs(g, w, d, legH, style);
      const bh = h - legH;
      g.add(box(w, bh, d, body, 0, legH));
      const rows = spec.category === 'nightstand' ? 2 : 3;
      for (let i = 0; i < rows; i++) {
        const y = legH + bh * (i + 0.5) / rows;
        g.add(box(w * 0.9, bh / rows - 0.03, 0.01, mat(lighten(spec.color, 0.12)), 0, y - (bh / rows - 0.03) / 2, d / 2 + 0.005));
        g.add(box(Math.min(0.15, w * 0.25), 0.015, 0.02, mat('#b8b8b8', 0.3, 0.8), 0, y, d / 2 + 0.015));
      }
      break;
    }
    case 'wardrobe': {
      g.add(box(w, h, d, body, 0, plinth));
      for (const sx of [-1, 1]) {
        g.add(box(w / 2 - 0.03, h - 0.06, 0.01, mat(lighten(spec.color, 0.1)), sx * w / 4, 0.03, d / 2 + 0.005));
        g.add(box(0.015, 0.25, 0.02, mat('#b8b8b8', 0.3, 0.8), sx * 0.05, h * 0.5, d / 2 + 0.015));
      }
      break;
    }
    case 'desk': case 'dining_table': case 'coffee_table': {
      const top = Math.min(0.05, h * 0.12) * (style === 'rustic' ? 1.6 : 1);
      legs(g, w, d, h - top, style);
      if (style === 'minimal') g.add(box(w * 0.6, h - top, d * 0.5, mat(spec.color, 0.8)));
      g.add(box(w, top, d, body, 0, h - top));
      if (spec.category === 'desk') g.add(box(w * 0.35, h * 0.55, d * 0.9, accent, w * 0.3, h * 0.4 - top));
      if (spec.category === 'coffee_table') g.add(box(w * 0.9, 0.02, d * 0.85, accent, 0, h * 0.3));
      break;
    }
    case 'chair': {
      const seatH = h * 0.5;
      legs(g, w, d, seatH, style, 0.02);
      if (style === 'minimal') g.add(box(w * 0.8, seatH, d * 0.8, accent));
      g.add(box(w, 0.05, d, body, 0, seatH));
      g.add(box(w, h - seatH, 0.05, body, 0, seatH, -d / 2 + 0.025));
      break;
    }
    case 'armchair': case 'sofa': {
      const seatH = h * 0.48;
      const arm = Math.min(0.2, w * 0.12);
      legs(g, w, d, legH, style);
      g.add(box(w, seatH - legH - 0.12, d, accent, 0, legH));
      const seats = spec.category === 'sofa' ? Math.max(2, Math.round((w - 2 * arm) / 0.7)) : 1;
      const sw = (w - 2 * arm) / seats;
      for (let i = 0; i < seats; i++) g.add(box(sw - 0.02, 0.14, d - 0.25, body, -w / 2 + arm + sw * (i + 0.5), seatH - 0.14, 0.1));
      g.add(box(w, h - legH, 0.22, body, 0, legH, -d / 2 + 0.11));
      for (const sx of [-1, 1]) g.add(box(arm, h * 0.68 - legH, d, accent, sx * (w / 2 - arm / 2), legH));
      break;
    }
    case 'tv_stand': {
      legs(g, w, d, legH, style);
      g.add(box(w, h - legH, d, body, 0, legH));
      g.add(box(w * 0.8, 0.02, d * 0.3, mat('#222'), 0, h));
      g.add(box(Math.min(w * 0.85, 1.4), Math.min(w * 0.85, 1.4) * 0.56, 0.04, mat('#111', 0.2, 0.4), 0, h + 0.08, -d * 0.1));
      g.add(box(0.04, 0.08, 0.04, mat('#222'), 0, h, -d * 0.1));
      break;
    }
    case 'bookshelf': {
      const t = 0.03;
      g.add(box(t, h, d, body, -w / 2 + t / 2)); g.add(box(t, h, d, body, w / 2 - t / 2));
      g.add(box(w, h, 0.01, accent, 0, 0, -d / 2 + 0.005));
      const shelves = Math.max(3, Math.round(h / 0.38));
      const bookColors = ['#8c2f39', '#2f5d8c', '#c9a227', '#3f7d4a', '#e8e1d3', '#4a3b5c'];
      for (let i = 0; i <= shelves; i++) {
        const y = (h - t) * i / shelves;
        g.add(box(w - 2 * t, t, d, body, 0, y));
        if (i < shelves) {
          let x = -w / 2 + t + 0.02; let k = i * 3;
          while (x < w / 2 - t - 0.06) {
            const bw = 0.03 + ((k * 7) % 5) * 0.008; const bh = (h / shelves) * (0.6 + ((k * 3) % 4) * 0.08);
            if (x + bw > w / 2 - t) break;
            g.add(box(bw, bh, d * 0.75, mat(bookColors[k % bookColors.length]), x + bw / 2, y + t, 0));
            x += bw + 0.004; k++;
            if ((k + i) % 9 === 0) x += 0.12;
          }
        }
      }
      break;
    }
    case 'lamp': {
      const r = Math.min(w, d) / 2;
      g.add(cyl(r * 0.5, r * 0.6, 0.04, legMat(style)));
      g.add(cyl(0.015, 0.015, h * 0.8, legMat(style), 0, 0.04));
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r, h * 0.22, 20, 1, true), new THREE.MeshStandardMaterial({ color: spec.color, side: THREE.DoubleSide, emissive: new THREE.Color(spec.color), emissiveIntensity: 0.35 }));
      shade.position.y = h * 0.89; g.add(shade);
      break;
    }
    case 'plant': {
      const r = Math.min(w, d) / 2;
      g.add(cyl(r * 0.6, r * 0.45, h * 0.3, mat(spec.color, 0.6)));
      const leaf = mat('#3e7c3a', 0.9);
      for (let i = 0; i < 5; i++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(r * (0.55 + (i % 2) * 0.15), 10, 8), leaf);
        const a = (i / 5) * Math.PI * 2;
        s.position.set(Math.cos(a) * r * 0.35, h * (0.55 + (i % 3) * 0.12), Math.sin(a) * r * 0.35);
        s.castShadow = true; g.add(s);
      }
      break;
    }
    case 'rug': {
      g.add(box(w, 0.012, d, mat(spec.color, 1)));
      g.add(box(w * 0.8, 0.014, d * 0.8, mat(lighten(spec.color, 0.25), 1)));
      g.children.forEach((c) => (c.castShadow = false));
      break;
    }
  }
  g.userData.spec = spec;
  return g;
}

// ---------- offscreen thumbnail rendering (tool translate: object_candidates -> furniture_options) ----------
let thumbRenderer: THREE.WebGLRenderer | null = null;
function getThumbRenderer(w: number, h: number) {
  if (!thumbRenderer) {
    thumbRenderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
    thumbRenderer.setPixelRatio(1);
  }
  thumbRenderer.setSize(w, h, false);
  return thumbRenderer;
}

export function lights(scene: THREE.Scene) {
  scene.add(new THREE.HemisphereLight('#ffffff', '#b9a98f', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 1.6);
  sun.position.set(3, 6, 4);
  scene.add(sun);
}

/** Render one furniture spec to a PNG data URL (3/4 front view). */
export function renderThumbnail(spec: FurnitureSpec, w = 200, h = 150): string {
  const r = getThumbRenderer(w, h);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#f4f1ec');
  lights(scene);
  const obj = buildFurniture(spec);
  scene.add(obj);
  const size = Math.max(spec.size.w, spec.size.d, spec.size.h + 0.3);
  const cam = new THREE.PerspectiveCamera(35, w / h, 0.01, 50);
  cam.position.set(size * 1.3, size * 1.1 + spec.size.h * 0.3, size * 2.0);
  cam.lookAt(0, spec.size.h * 0.45, 0);
  r.render(scene, cam);
  return r.domElement.toDataURL('image/png');
}

/** Render an arbitrary scene from a camera to a data URL (used for workspace miniatures). */
export function renderToDataURL(scene: THREE.Scene, cam: THREE.Camera, w: number, h: number): string {
  const r = getThumbRenderer(w, h);
  r.render(scene, cam);
  return r.domElement.toDataURL('image/png');
}
