// Procedural H&E-like whole-slide scan, used because no real slide is available offline.
// This is an input source (it produces scan_1), not a step of the design.
import sharp from 'sharp';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function valueNoise(rand: () => number, gw: number, gh: number) {
  const g = Array.from({ length: (gw + 1) * (gh + 1) }, rand);
  const s = (t: number) => t * t * (3 - 2 * t);
  return (u: number, v: number) => {
    // u,v in [0,1]
    const x = u * gw;
    const y = v * gh;
    const x0 = Math.min(gw - 1, Math.floor(x));
    const y0 = Math.min(gh - 1, Math.floor(y));
    const fx = s(x - x0);
    const fy = s(y - y0);
    const i = (xx: number, yy: number) => g[yy * (gw + 1) + xx];
    const a = i(x0, y0) * (1 - fx) + i(x0 + 1, y0) * fx;
    const b = i(x0, y0 + 1) * (1 - fx) + i(x0 + 1, y0 + 1) * fx;
    return a * (1 - fy) + b * fy;
  };
}

export async function generateSyntheticScan(seed: number, width = 3072, height = 2048): Promise<Buffer> {
  const rand = mulberry32(seed);
  const buf = Buffer.alloc(width * height * 3);
  const tissueN = valueNoise(rand, 5, 4);
  const tissueN2 = valueNoise(rand, 14, 10);
  const densityN = valueNoise(rand, 7, 5);
  const fiberN = valueNoise(rand, 90, 60);
  const fiberN2 = valueNoise(rand, 300, 200);

  const tissueAt = (x: number, y: number) => {
    const u = x / width;
    const v = y / height;
    const edge = Math.min(u, v, 1 - u, 1 - v);
    const t = 0.65 * tissueN(u, v) + 0.35 * tissueN2(u, v) + Math.min(0.25, edge * 2) - 0.12;
    return t;
  };
  const densityAt = (x: number, y: number) => Math.pow(densityN(x / width, y / height), 2.2);

  // Background: glass + eosin stroma.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      const t = tissueAt(x, y);
      const u = x / width;
      const v = y / height;
      if (t < 0.38) {
        const g = 242 + rand() * 6;
        buf[i] = g;
        buf[i + 1] = g - 2;
        buf[i + 2] = g + 2;
      } else {
        const f = 0.6 * fiberN(u, v) + 0.4 * fiberN2(u, v);
        const edgeFade = Math.min(1, (t - 0.38) / 0.05);
        const r = 236 - 30 * f + rand() * 6;
        const gch = 168 - 50 * f + rand() * 6;
        const b = 206 - 26 * f + rand() * 6;
        buf[i] = 242 * (1 - edgeFade) + r * edgeFade;
        buf[i + 1] = 240 * (1 - edgeFade) + gch * edgeFade;
        buf[i + 2] = 244 * (1 - edgeFade) + b * edgeFade;
      }
    }
  }

  const blend = (x: number, y: number, rgb: [number, number, number], alpha: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const i = (y * width + x) * 3;
    buf[i] = buf[i] * (1 - alpha) + rgb[0] * alpha;
    buf[i + 1] = buf[i + 1] * (1 - alpha) + rgb[1] * alpha;
    buf[i + 2] = buf[i + 2] * (1 - alpha) + rgb[2] * alpha;
  };

  const ellipse = (cx: number, cy: number, rx: number, ry: number, rot: number, rgb: [number, number, number], speckle: number, rough = 0) => {
    const R = Math.ceil(Math.max(rx, ry) * (1 + rough)) + 2;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const phase = rand() * 6.28;
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const px = dx * c + dy * s;
        const py = -dx * s + dy * c;
        const ang = Math.atan2(py, px);
        const rr = 1 + rough * Math.sin(ang * 5 + phase) * Math.sin(ang * 3 - phase);
        const d = Math.sqrt((px / rx) ** 2 + (py / ry) ** 2) / rr;
        if (d <= 1.08) {
          const a = d > 0.92 ? (1.08 - d) / 0.16 : 1;
          const sp = 1 - speckle + speckle * 2 * rand();
          blend(Math.round(cx + dx), Math.round(cy + dy), [rgb[0] * sp, rgb[1] * sp, rgb[2] * sp], 0.92 * a);
        }
      }
    }
  };

  const halo = (cx: number, cy: number, r: number) => {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const d = Math.hypot(dx, dy) / r;
        if (d <= 1) blend(Math.round(cx + dx), Math.round(cy + dy), [246, 226, 238], 0.55 * (1 - d * d));
      }
  };

  // Ordinary nuclei, density-modulated.
  const attempts = Math.round((width * height) / 230);
  for (let k = 0; k < attempts; k++) {
    const x = rand() * width;
    const y = rand() * height;
    if (tissueAt(x, y) < 0.42) continue;
    if (rand() > densityAt(x, y) * 1.1 + 0.02) continue;
    const lymph = rand() < 0.05;
    if (lymph) {
      ellipse(x, y, 4.5, 4.5, 0, [84, 54, 132], 0.12);
    } else {
      const r = 6 + rand() * 3.5;
      const shade = 0.85 + rand() * 0.3;
      ellipse(x, y, r, r * (0.6 + rand() * 0.3), rand() * Math.PI, [118 * shade, 74 * shade, 160 * shade], 0.22, 0.08);
    }
  }

  // Mitotic figures (dark, irregular, condensed chromatin) biased toward dense areas.
  const nMit = 26 + Math.floor(rand() * 10);
  let placed = 0;
  for (let k = 0; placed < nMit && k < 20000; k++) {
    const x = 30 + rand() * (width - 60);
    const y = 30 + rand() * (height - 60);
    if (tissueAt(x, y) < 0.45) continue;
    if (rand() > densityAt(x, y) * 1.4) continue;
    placed++;
    halo(x, y, 16);
    const kind = rand();
    const rot = rand() * Math.PI;
    const dark: [number, number, number] = [42, 18, 70];
    if (kind < 0.45) {
      // metaphase plate
      ellipse(x, y, 11 + rand() * 3, 3.5, rot, dark, 0.3, 0.35);
    } else if (kind < 0.75) {
      // anaphase: two parallel bars
      const ox = Math.cos(rot + Math.PI / 2) * 8;
      const oy = Math.sin(rot + Math.PI / 2) * 8;
      ellipse(x + ox, y + oy, 9, 3, rot, dark, 0.3, 0.35);
      ellipse(x - ox, y - oy, 9, 3, rot, dark, 0.3, 0.35);
    } else {
      // prometaphase: clumped dark irregular ball
      ellipse(x, y, 8, 7, rot, dark, 0.45, 0.45);
    }
  }

  // Mimics: apoptotic bodies (dark round with eosinophilic rim).
  for (let k = 0; k < 18; k++) {
    const x = rand() * width;
    const y = rand() * height;
    if (tissueAt(x, y) < 0.45) continue;
    ellipse(x, y, 8, 8, 0, [214, 120, 170], 0.05);
    ellipse(x, y, 4, 4, 0, [55, 28, 80], 0.1);
  }

  return sharp(buf, { raw: { width, height, channels: 3 } }).blur(0.7).png({ compressionLevel: 6 }).toBuffer();
}
