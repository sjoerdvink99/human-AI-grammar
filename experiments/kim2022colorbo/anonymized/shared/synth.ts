// Synthetic pencil sketches: used to generate the seed r1 table, the sample r4 photo and tests.
import { ComponentClass, HEIGHT, Raster, WIDTH } from './types.js';

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Paper {
  raster: Raster;
  constructor(public rand: () => number, width = WIDTH, height = HEIGHT) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i += 4) {
      const n = 240 + Math.floor(rand() * 10); // off-white paper with grain
      data[i] = n;
      data[i + 1] = n;
      data[i + 2] = n - 6;
      data[i + 3] = 255;
    }
    this.raster = { width, height, data };
  }
  dot(x: number, y: number, r = 1.4) {
    const { width, height, data } = this.raster;
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++)
      for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const px = Math.round(x + dx);
        const py = Math.round(y + dy);
        if (px < 0 || py < 0 || px >= width || py >= height) continue;
        const i = (py * width + px) * 4;
        data[i] = data[i + 1] = data[i + 2] = 50;
      }
  }
  line(x0: number, y0: number, x1: number, y1: number, jitter = 1) {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(2, Math.ceil(len));
    const wob = (this.rand() - 0.5) * jitter * 2;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const off = Math.sin(t * Math.PI) * wob;
      const nx = -(y1 - y0) / (len || 1);
      const ny = (x1 - x0) / (len || 1);
      this.dot(x0 + (x1 - x0) * t + nx * off, y0 + (y1 - y0) * t + ny * off);
    }
  }
  rect(x: number, y: number, w: number, h: number) {
    const j = () => (this.rand() - 0.5) * 2;
    // corners overshoot slightly so the outline is closed
    this.line(x - 1, y + j(), x + w + 1, y + j());
    this.line(x + w + j(), y - 1, x + w + j(), y + h + 1);
    this.line(x + w + 1, y + h + j(), x - 1, y + h + j());
    this.line(x + j(), y + h + 1, x + j(), y - 1);
  }
  squiggle(x: number, y: number, w: number, amp: number) {
    let px = x;
    let py = y;
    const freq = 0.25 + this.rand() * 0.15;
    for (let i = 1; i <= w; i++) {
      const nx = x + i;
      const ny = y + Math.sin(i * freq) * amp;
      this.line(px, py, nx, ny, 0);
      px = nx;
      py = ny;
    }
  }
  cross(x: number, y: number, w: number, h: number) {
    this.line(x, y, x + w, y + h);
    this.line(x + w, y, x, y + h);
  }
}

/** Draw one example of a class with its top-left at (x, y). Returns its approximate size. */
export function drawExample(p: Paper, cls: ComponentClass, x: number, y: number): { w: number; h: number } {
  const r = p.rand;
  switch (cls) {
    case 'button': {
      const w = 80 + r() * 90;
      const h = 30 + r() * 22;
      p.rect(x, y, w, h);
      const sw = w * (0.4 + r() * 0.25);
      p.squiggle(x + (w - sw) / 2, y + h / 2, sw, 3 + r() * 2);
      return { w, h };
    }
    case 'text_input': {
      const w = 170 + r() * 160;
      const h = 26 + r() * 14;
      p.rect(x, y, w, h);
      return { w, h };
    }
    case 'checkbox': {
      const s = 16 + r() * 12;
      p.rect(x, y, s, s);
      if (r() < 0.5) {
        p.line(x + s * 0.3, y + s * 0.5, x + s * 0.45, y + s * 0.7, 0);
        p.line(x + s * 0.45, y + s * 0.7, x + s * 0.72, y + s * 0.3, 0);
      }
      return { w: s, h: s };
    }
    case 'image': {
      const w = 100 + r() * 140;
      const h = 80 + r() * 90;
      p.rect(x, y, w, h);
      p.cross(x, y, w, h);
      return { w, h };
    }
    case 'text': {
      const words = 1 + Math.floor(r() * 4);
      let cx = x;
      const amp = 3 + r() * 3;
      for (let i = 0; i < words; i++) {
        const ww = 28 + r() * 45;
        p.squiggle(cx, y + amp, ww, amp);
        cx += ww + 8 + r() * 12;
      }
      return { w: cx - x, h: amp * 2 };
    }
  }
}

/** A sample wireframe used as the default r4 photo layer. */
export function sampleSketch(seed = 7): Raster {
  const p = new Paper(rng(seed));
  const r = p.rand;
  p.rect(40, 30, 200, 140);
  p.cross(40, 30, 200, 140);
  let cx = 280;
  for (const w of [60, 45, 80]) {
    p.squiggle(cx, 50, w, 5);
    cx += w + 14;
  }
  cx = 280;
  for (const w of [50, 70, 40, 55]) {
    p.squiggle(cx, 95, w, 3);
    cx += w + 12;
  }
  p.rect(280, 130, 300, 34);
  p.rect(40, 215, 22, 22);
  p.line(46, 226, 51, 232, 0);
  p.line(51, 232, 58, 220, 0);
  p.squiggle(78, 226, 90, 4);
  p.rect(40, 270, 520, 36);
  p.rect(40, 350, 130, 42);
  p.squiggle(70, 371, 70, 4);
  p.rect(200, 350, 130, 42);
  p.squiggle(225, 371, 80, 4);
  void r;
  return p.raster;
}
