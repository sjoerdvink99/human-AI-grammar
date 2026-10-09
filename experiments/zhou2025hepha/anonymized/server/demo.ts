// Synthetic demo dataset: PNG images of coloured shapes, written with a tiny PNG encoder.
// Labels: "warm" (red/orange/yellow), "cool" (blue/green/purple), "neutral" (gray/black).
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function encodePng(w: number, h: number, rgb: Uint8Array): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const COLORS: Record<string, [number, number, number]> = {
  red: [220, 40, 40],
  orange: [245, 140, 20],
  yellow: [235, 205, 30],
  blue: [40, 90, 220],
  green: [40, 170, 70],
  purple: [140, 60, 190],
  gray: [140, 140, 140],
  black: [25, 25, 25],
};
const LABEL_OF: Record<string, string> = {
  red: "warm",
  orange: "warm",
  yellow: "warm",
  blue: "cool",
  green: "cool",
  purple: "cool",
  gray: "neutral",
  black: "neutral",
};
const SHAPES = ["circle", "square", "triangle"] as const;

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function draw(shape: string, color: [number, number, number], count: number, big: boolean, rand: () => number): Buffer {
  const W = 160;
  const img = new Uint8Array(W * W * 3).fill(250);
  const r = big ? 34 : 16;
  const centers: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    for (let t = 0; t < 50; t++) {
      const cx = r + 4 + rand() * (W - 2 * r - 8);
      const cy = r + 4 + rand() * (W - 2 * r - 8);
      if (centers.every(([x, y]) => Math.hypot(x - cx, y - cy) > 2 * r + 4) || t === 49) {
        centers.push([cx, cy]);
        break;
      }
    }
  }
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++)
      for (const [cx, cy] of centers) {
        const dx = x - cx,
          dy = y - cy;
        let inside = false;
        if (shape === "circle") inside = dx * dx + dy * dy <= r * r;
        else if (shape === "square") inside = Math.abs(dx) <= r * 0.85 && Math.abs(dy) <= r * 0.85;
        else inside = dy <= r * 0.8 && dy >= -r && Math.abs(dx) <= ((dy + r) / (1.8 * r)) * r;
        if (inside) img.set(color, (y * W + x) * 3);
      }
  return encodePng(W, W, img);
}

export interface DemoItem {
  file: string;
  label: string;
  reference: boolean;
}

export function makeDemo(dir: string, n = 36): DemoItem[] {
  const rand = rng(42);
  const names = Object.keys(COLORS);
  const items: DemoItem[] = [];
  const write = (file: string, colorName: string, reference: boolean) => {
    const shape = SHAPES[Math.floor(rand() * SHAPES.length)];
    const count = 1 + Math.floor(rand() * 3);
    const big = rand() < 0.5;
    fs.writeFileSync(path.join(dir, file), draw(shape, COLORS[colorName], count, big, rand));
    items.push({ file, label: LABEL_OF[colorName], reference });
  };
  for (let i = 0; i < n; i++) write(`demo_${String(i + 1).padStart(2, "0")}.png`, names[Math.floor(rand() * names.length)], false);
  // Two references per label.
  for (const [i, c] of ["red", "yellow", "blue", "green", "gray", "black"].entries()) write(`ref_${i + 1}_${c}.png`, c, true);
  return items;
}
