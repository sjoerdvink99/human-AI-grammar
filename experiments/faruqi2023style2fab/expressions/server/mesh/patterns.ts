// Deterministic displacement patterns evaluated in object space. Each returns roughly [-1, 1].
import type { StyleLayer } from '../../shared/types.ts';

const perm = new Uint8Array(512);
{
  const p = Array.from({ length: 256 }, (_, i) => i);
  let s = 42;
  for (let i = 255; i > 0; i--) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const j = s % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
}
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number) => a + t * (b - a);
function grad(h: number, x: number, y: number, z: number) {
  const g = h & 15;
  const u = g < 8 ? x : y;
  const v = g < 4 ? y : g === 12 || g === 14 ? x : z;
  return ((g & 1) === 0 ? u : -u) + ((g & 2) === 0 ? v : -v);
}
/** Improved Perlin noise, ~[-1, 1]. */
export function perlin(x: number, y: number, z: number) {
  const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
  x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
  const u = fade(x), v = fade(y), w = fade(z);
  const A = perm[X] + Y, AA = perm[A] + Z, AB = perm[A + 1] + Z;
  const B = perm[X + 1] + Y, BA = perm[B] + Z, BB = perm[B + 1] + Z;
  return lerp(
    lerp(lerp(grad(perm[AA], x, y, z), grad(perm[BA], x - 1, y, z), u), lerp(grad(perm[AB], x, y - 1, z), grad(perm[BB], x - 1, y - 1, z), u), v),
    lerp(lerp(grad(perm[AA + 1], x, y, z - 1), grad(perm[BA + 1], x - 1, y, z - 1), u), lerp(grad(perm[AB + 1], x, y - 1, z - 1), grad(perm[BB + 1], x - 1, y - 1, z - 1), u), v),
    w,
  );
}

function fbm(x: number, y: number, z: number, octaves = 3) {
  let s = 0, a = 1, f = 1, n = 0;
  for (let o = 0; o < octaves; o++) {
    s += a * perlin(x * f, y * f, z * f);
    n += a;
    a *= 0.5;
    f *= 2;
  }
  return (s / n) * 1.6;
}

function hash3(i: number, j: number, k: number) {
  let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return [((h & 0xff) / 255), (((h >>> 8) & 0xff) / 255), (((h >>> 16) & 0xff) / 255)];
}

/** Worley distances F1, F2 for cell size 1. */
function worley(x: number, y: number, z: number): [number, number] {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let f1 = Infinity, f2 = Infinity;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
    const [hx, hy, hz] = hash3(xi + i, yi + j, zi + k);
    const d = Math.hypot(xi + i + hx - x, yi + j + hy - y, zi + k + hz - z);
    if (d < f1) {
      f2 = f1;
      f1 = d;
    } else if (d < f2) f2 = d;
  }
  return [f1, f2];
}

const AX = { x: 0, y: 1, z: 2 } as const;

export function evalPattern(layer: StyleLayer, p: [number, number, number]): number {
  const f = layer.frequency;
  const a = AX[layer.axis];
  const h = p[a];
  // angle around the chosen axis
  const u = p[(a + 1) % 3], w = p[(a + 2) % 3];
  const theta = Math.atan2(w, u);
  let v: number;
  switch (layer.pattern) {
    case 'noise':
      v = fbm(p[0] * f, p[1] * f, p[2] * f);
      break;
    case 'ridged': {
      const r = 1 - Math.abs(fbm(p[0] * f, p[1] * f, p[2] * f, 2));
      v = r * r * 2 - 1;
      break;
    }
    case 'waves':
      v = Math.sin(2 * Math.PI * f * h);
      break;
    case 'stripes':
      v = Math.tanh(4 * Math.sin(Math.max(1, Math.round(f / 2)) * theta));
      break;
    case 'spiral':
      v = Math.sin(Math.max(1, Math.round(f / 3)) * theta + 2 * Math.PI * f * h * 0.5);
      break;
    case 'bumps': {
      const [f1] = worley(p[0] * f, p[1] * f, p[2] * f);
      v = Math.max(0, 1 - f1 / 0.45) ** 2 * 2 - 0.4;
      break;
    }
    case 'cells': {
      const [f1, f2] = worley(p[0] * f, p[1] * f, p[2] * f);
      v = 1 - Math.min(1, (f2 - f1) * 6) * 2;
      break;
    }
    case 'knurl': {
      const n = Math.max(2, Math.round(f / 2));
      v = Math.sin(n * theta + 2 * Math.PI * f * h * 0.5) * Math.sin(n * theta - 2 * Math.PI * f * h * 0.5);
      break;
    }
    default:
      v = 0;
  }
  const s = layer.sharpness;
  if (s > 0) v = Math.sign(v) * Math.abs(v) ** (1 - 0.75 * s);
  return Math.max(-1.2, Math.min(1.2, v));
}
