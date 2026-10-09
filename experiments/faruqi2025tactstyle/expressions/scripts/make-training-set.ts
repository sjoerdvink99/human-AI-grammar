/**
 * Generates the default training set for process 1: tileable texture images (training_images)
 * paired with reference heightfields (reference_heightfields), 128×128 PNGs in public/training.
 * Also writes a few extra texture images (not used for training) to public/textures as prompts.
 */
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";

const S = 128;
type RGB = [number, number, number];
type Pattern = (x: number, y: number) => { h: number; c: RGB };

// deterministic value noise
function hash(x: number, y: number, seed: number) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise(x: number, y: number, period: number, seed: number) {
  const fx = (x / S) * period, fy = (y / S) * period;
  const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
  const w = (i: number) => ((i % period) + period) % period;
  const s = (t: number) => t * t * (3 - 2 * t);
  const a = hash(w(x0), w(y0), seed), b = hash(w(x0 + 1), w(y0), seed), c = hash(w(x0), w(y0 + 1), seed), d = hash(w(x0 + 1), w(y0 + 1), seed);
  return a + (b - a) * s(tx) + (c - a) * s(ty) + (a - b - c + d) * s(tx) * s(ty);
}
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as RGB;
const tau = Math.PI * 2;

const patterns: Record<string, Pattern> = {
  bricks: (x, y) => {
    const row = Math.floor(y / 16), off = row % 2 ? 16 : 0;
    const bx = (x + off) % 32, by = y % 16;
    const mortar = bx < 3 || by < 3;
    const n = noise(x, y, 16, 1);
    return mortar ? { h: 0.1, c: [200, 195, 185] } : { h: 0.8 + 0.15 * n, c: mix([150, 55, 40], [110, 40, 30], n) };
  },
  dots: (x, y) => {
    const cx = (x % 32) - 16, cy = (y % 32) - 16, r = Math.hypot(cx, cy);
    const h = r < 10 ? Math.sqrt(1 - (r / 10) ** 2) : 0;
    return { h, c: mix([235, 230, 220], [60, 70, 90], h) };
  },
  waves: (x, y) => {
    const v = 0.5 + 0.5 * Math.sin((tau * (x + 6 * Math.sin((tau * y) / S))) / 21.333);
    return { h: v, c: mix([20, 60, 110], [140, 190, 230], v) };
  },
  weave: (x, y) => {
    const cx = Math.floor(x / 16), cy = Math.floor(y / 16), lx = x % 16, ly = y % 16;
    const horiz = (cx + cy) % 2 === 0;
    const t = horiz ? Math.sin((Math.PI * ly) / 16) : Math.sin((Math.PI * lx) / 16);
    const stripe = horiz ? 0.85 + 0.15 * Math.sin((tau * lx) / 4) : 0.85 + 0.15 * Math.sin((tau * ly) / 4);
    const h = t * stripe;
    return { h, c: mix([90, 70, 40], [210, 180, 120], h) };
  },
  cobbles: (x, y) => {
    // worley-like: nearest of jittered points on an 4x4 wrapped grid
    let d1 = 1e9, d2 = 1e9;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const px = (i + 0.2 + 0.6 * hash(i, j, 7)) * 32, py = (j + 0.2 + 0.6 * hash(i, j, 8)) * 32;
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        const d = Math.hypot(x - px - ox, y - py - oy);
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
      }
    }
    const edge = Math.min(1, (d2 - d1) / 8);
    const n = noise(x, y, 8, 3);
    return { h: Math.sqrt(edge), c: mix([70, 65, 60], mix([150, 140, 125], [120, 115, 105], n), edge) };
  },
  ridges: (x, y) => {
    const v = Math.abs(Math.sin((tau * (y + 10 * noise(x, y, 4, 5))) / 16));
    return { h: 1 - v, c: mix([235, 220, 190], [140, 100, 60], 1 - v) };
  },
};

const extraTextures: Record<string, Pattern> = {
  scales: (x, y) => {
    const row = Math.floor(y / 16), off = row % 2 ? 8 : 0;
    const cx = ((x + off) % 16) - 8, cy = (y % 16) - 2, r = Math.hypot(cx, cy);
    const h = r < 12 ? 1 - r / 12 : 0;
    return { h, c: mix([20, 80, 50], [120, 200, 120], h) };
  },
  wood: (x, y) => {
    const r = Math.sin((tau * (x + 20 * noise(x, y, 2, 9))) / 12.8);
    const v = 0.5 + 0.5 * r;
    return { h: v, c: mix([120, 70, 35], [200, 150, 95], v) };
  },
  checker: (x, y) => {
    const v = (Math.floor(x / 32) + Math.floor(y / 32)) % 2;
    return { h: v, c: v ? [30, 30, 30] : [230, 230, 230] };
  },
};

function write(file: string, pat: Pattern, which: "c" | "h") {
  const png = new PNG({ width: S, height: S });
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const { h, c } = pat(x, y);
    const i = (y * S + x) * 4;
    const v = which === "h" ? [h * 255, h * 255, h * 255] : c;
    png.data[i] = v[0]; png.data[i + 1] = v[1]; png.data[i + 2] = v[2]; png.data[i + 3] = 255;
  }
  fs.writeFileSync(file, PNG.sync.write(png));
}

const tdir = path.resolve("public/training"), xdir = path.resolve("public/textures");
fs.mkdirSync(tdir, { recursive: true });
fs.mkdirSync(xdir, { recursive: true });
for (const [name, p] of Object.entries(patterns)) {
  write(path.join(tdir, `${name}_texture.png`), p, "c");
  write(path.join(tdir, `${name}_height.png`), p, "h");
}
for (const [name, p] of Object.entries(extraTextures)) write(path.join(xdir, `${name}.png`), p, "c");
console.log("wrote", Object.keys(patterns).length, "pairs and", Object.keys(extraTextures).length, "extra textures");
