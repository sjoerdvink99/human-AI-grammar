// Generates a synthetic "shapes" dataset as PNG files so the app can be tried
// without uploading anything. Pure Node: a tiny rasterizer + PNG encoder.
//
//   node scripts/make-sample.js            -> sample/pool/*.png, sample/holdout/<class>/*.png
//
// Ground-truth classes (hidden from the app for the pool):
//   stop  : contains at least one red circle
//   go    : otherwise, contains two or more green shapes
//   other : everything else
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'sample');
const W = 160, H = 160;

const COLORS = { red: [220, 40, 40], green: [40, 170, 60], blue: [40, 90, 220], yellow: [235, 200, 30] };
const SHAPES = ['circle', 'square', 'triangle'];

let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];

function crcTable() {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
}
const CRC = crcTable();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(px) {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    px.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function draw(shapes) {
  const px = Buffer.alloc(W * H * 3, 245);
  for (const s of shapes) {
    const [r, g, b] = COLORS[s.color];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = x - s.x, dy = y - s.y;
      let inside = false;
      if (s.shape === 'circle') inside = dx * dx + dy * dy <= s.r * s.r;
      else if (s.shape === 'square') inside = Math.abs(dx) <= s.r * 0.85 && Math.abs(dy) <= s.r * 0.85;
      else inside = dy <= s.r * 0.8 && dy >= -s.r && Math.abs(dx) <= ((dy + s.r) / (1.8 * s.r)) * s.r;
      if (inside) { const i = (y * W + x) * 3; px[i] = r; px[i + 1] = g; px[i + 2] = b; }
    }
  }
  return encodePNG(px);
}

function randomScene() {
  const n = 1 + Math.floor(rand() * 4);
  const cells = [[40, 40], [120, 40], [40, 120], [120, 120]].sort(() => rand() - 0.5);
  return Array.from({ length: n }, (_, i) => ({
    shape: pick(SHAPES), color: pick(Object.keys(COLORS)),
    x: cells[i][0] + Math.floor(rand() * 10 - 5), y: cells[i][1] + Math.floor(rand() * 10 - 5),
    r: 22 + Math.floor(rand() * 12),
  }));
}
export function classify(shapes) {
  if (shapes.some((s) => s.shape === 'circle' && s.color === 'red')) return 'stop';
  if (shapes.filter((s) => s.color === 'green').length >= 2) return 'go';
  return 'other';
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'pool'), { recursive: true });
const truth = {};
for (let i = 0; i < 40; i++) {
  const sc = randomScene();
  const name = `pool_${String(i).padStart(2, '0')}.png`;
  fs.writeFileSync(path.join(OUT, 'pool', name), draw(sc));
  truth[name] = classify(sc);
}
const perClass = { stop: 0, go: 0, other: 0 };
let guard = 0;
while (Object.values(perClass).some((v) => v < 6) && guard++ < 5000) {
  const sc = randomScene();
  const c = classify(sc);
  if (perClass[c] >= 6) continue;
  const dir = path.join(OUT, 'holdout', c);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `holdout_${c}_${perClass[c]}.png`), draw(sc));
  perClass[c]++;
}
fs.writeFileSync(path.join(OUT, 'pool_truth.json'), JSON.stringify(truth, null, 2));
console.log('sample written to', OUT, perClass);
