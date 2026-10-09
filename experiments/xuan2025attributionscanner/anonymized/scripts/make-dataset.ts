// Generates the bundled synthetic dataset "shapes": r1 images + r2 labels.
// Shapes (circle / square / triangle) on textured backgrounds. In the train split the
// background colour is strongly correlated with the class (a planted spurious cue);
// in the test split it is mostly decorrelated and some shapes are faint, so a classifier
// that leans on the background makes systematic, clusterable errors.
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('data/datasets/shapes');
const IMG = path.join(ROOT, 'images');
fs.mkdirSync(IMG, { recursive: true });

const CLASSES = ['circle', 'square', 'triangle'] as const;
const BG: Record<string, { name: string; fill: string; stroke: string }> = {
  circle: { name: 'blue', fill: '#3b82c4', stroke: '#2a6aa5' },
  square: { name: 'green', fill: '#4f9d4a', stroke: '#3c7f38' },
  triangle: { name: 'orange', fill: '#e39b3b', stroke: '#c47f25' },
};

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];

function shapeSvg(cls: string, cx: number, cy: number, size: number, col: string, op: number) {
  if (cls === 'circle') return `<circle cx="${cx}" cy="${cy}" r="${size / 2}" fill="${col}" opacity="${op}"/>`;
  if (cls === 'square') return `<rect x="${cx - size / 2}" y="${cy - size / 2}" width="${size}" height="${size}" fill="${col}" opacity="${op}"/>`;
  return `<polygon points="${cx},${cy - size / 2} ${cx - size / 2},${cy + size / 2} ${cx + size / 2},${cy + size / 2}" fill="${col}" opacity="${op}"/>`;
}

function svg(cls: string, bgKey: string, faint: boolean, texture: 'stripes' | 'dots', distractor: string | null) {
  const bg = BG[bgKey];
  const S = 256;
  const size = faint ? 40 + rnd() * 20 : 70 + rnd() * 40;
  const cx = 60 + rnd() * (S - 120);
  const cy = 60 + rnd() * (S - 120);
  const op = faint ? 0.35 : 1;
  const col = pick(['#f5f5f5', '#222222', '#c0392b', '#8e44ad']);
  let shape = shapeSvg(cls, cx, cy, size, col, op);
  if (distractor) {
    // A second, different shape in the opposite corner region makes shape evidence ambiguous.
    const dx = cx < S / 2 ? S - 50 : 50;
    const dy = cy < S / 2 ? S - 50 : 50;
    shape += shapeSvg(distractor, dx, dy, 55, pick(['#f5f5f5', '#222222']), 1);
  }
  const tex = texture === 'stripes'
    ? Array.from({ length: 16 }, (_, i) => `<line x1="${i * 18 - 40}" y1="0" x2="${i * 18 + 40}" y2="${S}" stroke="${bg.stroke}" stroke-width="5"/>`).join('')
    : Array.from({ length: 64 }, (_, i) => `<circle cx="${(i % 8) * 32 + 16}" cy="${Math.floor(i / 8) * 32 + 16}" r="5" fill="${bg.stroke}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><rect width="${S}" height="${S}" fill="${bg.fill}"/>${tex}${shape}</svg>`;
}

const rows: string[] = ['id,file,label,split,background,faint,distractor'];
let n = 0;
async function make(split: 'train' | 'test', count: number, pCorrelated: number, pFaint: number, pDistractor: number) {
  for (let i = 0; i < count; i++) {
    const cls = CLASSES[i % 3];
    const bgKey = rnd() < pCorrelated ? cls : pick(CLASSES.filter((c) => c !== cls));
    const faint = rnd() < pFaint;
    const distractor = rnd() < pDistractor ? pick(CLASSES.filter((c) => c !== cls)) : null;
    const id = `${split}_${String(n++).padStart(3, '0')}`;
    const file = `${id}.png`;
    await sharp(Buffer.from(svg(cls, bgKey, faint, rnd() < 0.5 ? 'stripes' : 'dots', distractor))).png().toFile(path.join(IMG, file));
    rows.push([id, file, cls, split, BG[bgKey].name, faint ? 1 : 0, distractor ?? ''].join(','));
  }
}

await make('train', 30, 1, 0.2, 0.6);
await make('test', 36, 0.35, 0.4, 0);
fs.writeFileSync(path.join(ROOT, 'labels.csv'), rows.join('\n') + '\n');
fs.writeFileSync(
  path.join(ROOT, 'concepts.json'),
  JSON.stringify(
    {
      classes: CLASSES,
      concepts: [
        'round shape', 'square shape', 'triangular shape',
        'blue background', 'green background', 'orange background',
        'striped texture', 'dotted texture', 'small or faint object', 'object near image border',
      ],
    },
    null,
    2,
  ),
);
console.log(`wrote ${n} images to ${IMG}`);
