// Built-in example content: procedural texture/heightfield pairs (training set and
// texture prompts) and sample meshes. Generated so the app works without downloads.

import { ImageGray, TextureImage, luminance } from './image';

export const SAMPLE_RES = 256;

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** Tileable value noise. */
function valueNoise(seed: number, cells: number) {
  const r = rng(seed);
  const g = Array.from({ length: cells * cells }, () => r());
  const at = (x: number, y: number) => g[(((y % cells) + cells) % cells) * cells + (((x % cells) + cells) % cells)];
  return (u: number, v: number) => {
    const x = u * cells, y = v * cells;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
    return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
  };
}

function fbm(seed: number, base: number, octaves = 4) {
  const ns = Array.from({ length: octaves }, (_, i) => valueNoise(seed + i * 97, base << i));
  return (u: number, v: number) => {
    let s = 0, a = 0.5, t = 0;
    for (const n of ns) { s += a * n(u, v); t += a; a *= 0.5; }
    return s / t;
  };
}

function voronoi(seed: number, cells: number) {
  const r = rng(seed);
  const pts = Array.from({ length: cells * cells }, () => [r(), r()]);
  return (u: number, v: number) => {
    const x = u * cells, y = v * cells;
    const cx = Math.floor(x), cy = Math.floor(y);
    let d1 = 9, d2 = 9;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const gx = cx + dx, gy = cy + dy;
      const p = pts[(((gy % cells) + cells) % cells) * cells + (((gx % cells) + cells) % cells)];
      const d = Math.hypot(gx + p[0] - x, gy + p[1] - y);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    return { d1, d2 };
  };
}

type Pixel = (u: number, v: number) => { h: number; c: [number, number, number] };

const mix = (a: number[], b: number[], t: number): [number, number, number] => [0, 1, 2].map((i) => a[i] * (1 - t) + b[i] * t) as [number, number, number];
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const GENERATORS: Record<string, (seed: number) => Pixel> = {
  bricks: (seed) => {
    const n = fbm(seed, 8);
    return (u, v) => {
      const rows = 8, cols = 4;
      const y = v * rows, row = Math.floor(y);
      const x = u * cols + (row % 2) * 0.5;
      const fx = x - Math.floor(x), fy = y - row;
      const edge = Math.min(fx, 1 - fx, (fy) * 2, (1 - fy) * 2) * 8;
      const h = smooth(0.15, 0.6, edge) * (0.85 + 0.15 * n(u, v));
      const brick = mix([0.55, 0.22, 0.15], [0.7, 0.35, 0.25], n(u * 3, v * 3));
      return { h, c: mix([0.85, 0.83, 0.78], brick, smooth(0.15, 0.4, edge)) }; // light mortar, dark bricks
    };
  },
  bumps: (seed) => {
    const n = fbm(seed, 6);
    return (u, v) => {
      const k = 10;
      const fx = (u * k) % 1 - 0.5, fy = (v * k) % 1 - 0.5;
      const r = Math.hypot(fx, fy);
      const h = Math.max(0, 1 - (r / 0.38) ** 2) ** 0.5;
      const shade = 0.35 + 0.55 * h + 0.1 * (n(u, v) - 0.5);
      return { h, c: [shade * 0.4, shade * 0.6, shade * 0.9] };
    };
  },
  corduroy: (seed) => {
    const n = fbm(seed, 16);
    return (u, v) => {
      const s = Math.sin((u * 18 + 0.1 * n(u, v)) * Math.PI * 2);
      const h = Math.pow(0.5 + 0.5 * s, 0.6);
      const b = 0.25 + 0.5 * h;
      return { h, c: [b * 0.6, b * 0.45, b * 0.3] };
    };
  },
  cobblestone: (seed) => {
    const vor = voronoi(seed, 7);
    const n = fbm(seed + 3, 8);
    return (u, v) => {
      const { d1, d2 } = vor(u, v);
      const gap = d2 - d1;
      const h = smooth(0.0, 0.25, gap) * (0.8 + 0.2 * n(u, v));
      const stone = mix([0.45, 0.43, 0.4], [0.7, 0.68, 0.62], n(u * 2, v * 2));
      return { h, c: mix([0.18, 0.16, 0.14], stone, smooth(0.02, 0.12, gap)) };
    };
  },
  wood: (seed) => {
    const n = fbm(seed, 4);
    return (u, v) => {
      const t = (u * 6 + 2.5 * n(u, v * 0.3)) % 1;
      const ring = smooth(0.0, 0.15, t) * (1 - smooth(0.85, 1, t));
      const h = 0.3 + 0.7 * ring;
      return { h, c: mix([0.35, 0.2, 0.1], [0.75, 0.55, 0.35], ring) };
    };
  },
  rock: (seed) => {
    const n = fbm(seed, 4, 6);
    return (u, v) => {
      const h = Math.pow(n(u, v), 1.4);
      const b = 0.2 + 0.7 * h;
      return { h, c: [b, b * 0.95, b * 0.88] };
    };
  },
  // texture-prompt-only samples (not used for training)
  scales: (seed) => {
    const n = fbm(seed, 8);
    return (u, v) => {
      const rows = 10, y = v * rows, row = Math.floor(y);
      const x = u * 8 + (row % 2) * 0.5;
      const fx = x - Math.floor(x) - 0.5, fy = y - row;
      const r = Math.hypot(fx, fy * 0.9);
      const h = Math.max(0, 1 - r / 0.62) * (0.9 + 0.1 * n(u, v));
      return { h, c: mix([0.05, 0.25, 0.2], [0.35, 0.75, 0.55], h) };
    };
  },
  hexagons: (seed) => {
    const n = fbm(seed, 6);
    return (u, v) => {
      const s = 6;
      const x = u * s * 1.732, y = v * s * 2;
      const q = [x - Math.round(x), y / 2 - Math.round(y / 2)];
      const q2 = [x - 0.5 - Math.round(x - 0.5), (y - 1) / 2 - Math.round((y - 1) / 2)];
      const d = Math.min(Math.hypot(q[0], q[1] * 1.15), Math.hypot(q2[0], q2[1] * 1.15));
      const h = 1 - smooth(0.36, 0.46, d);
      return { h, c: mix([0.95, 0.9, 0.6], [0.9, 0.65, 0.1], h * (0.8 + 0.2 * n(u, v))) };
    };
  },
  bark: (seed) => {
    const n = fbm(seed, 4, 5);
    return (u, v) => {
      const t = Math.abs(Math.sin((u * 7 + 0.8 * n(u * 0.5, v * 2)) * Math.PI));
      const h = Math.pow(t, 0.4) * (0.7 + 0.3 * n(u * 3, v * 3));
      const b = 0.15 + 0.5 * h;
      return { h, c: [b * 0.9, b * 0.7, b * 0.5] };
    };
  },
  weave: (seed) => {
    const n = fbm(seed, 16);
    return (u, v) => {
      const k = 12, x = u * k, y = v * k;
      const cx = Math.floor(x), cy = Math.floor(y);
      const fx = x - cx, fy = y - cy;
      const horiz = (cx + cy) % 2 === 0;
      const across = horiz ? fy : fx;
      const along = horiz ? fx : fy;
      const h = Math.sin(across * Math.PI) * (0.6 + 0.4 * Math.sin(along * Math.PI));
      const base = horiz ? [0.75, 0.2, 0.25] : [0.9, 0.85, 0.8];
      return { h, c: mix([0.1, 0.05, 0.05], base, 0.3 + 0.7 * h * (0.9 + 0.1 * n(u, v))) };
    };
  },
};

export const TRAINING_KINDS = ['bricks', 'bumps', 'corduroy', 'cobblestone', 'wood', 'rock'];
export const PROMPT_KINDS = ['scales', 'hexagons', 'bark', 'weave', 'cobblestone', 'wood'];

export interface TexturePair {
  texture: TextureImage;
  height: ImageGray;
}

export function generatePair(kind: string, seed = 1, res = SAMPLE_RES): TexturePair {
  const px = GENERATORS[kind](seed);
  const rgb = new Float32Array(res * res * 3);
  const h = new Float32Array(res * res);
  for (let y = 0; y < res; y++) for (let x = 0; x < res; x++) {
    const p = px(x / res, y / res);
    const i = y * res + x;
    h[i] = p.h;
    rgb[3 * i] = Math.min(1, Math.max(0, p.c[0]));
    rgb[3 * i + 1] = Math.min(1, Math.max(0, p.c[1]));
    rgb[3 * i + 2] = Math.min(1, Math.max(0, p.c[2]));
  }
  return {
    texture: { name: kind, w: res, h: res, rgb, gray: luminance(rgb, res, res) },
    height: { w: res, h: res, data: h },
  };
}
