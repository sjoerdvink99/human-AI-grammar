// Synthetic seed content: inspiration gallery (r1), shop catalog (r5) and a sample photo for r3.
// Rendered from SVG with sharp so the app runs without any downloaded data.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { PATHS } from './paths.js';

export const CATEGORIES = ['top', 'outerwear', 'dress', 'bottom']; // r4 value set
export const PALETTES = ['warm', 'cool', 'neutral', 'bright']; // r8 value set

const COLORS = {
  warm: [['rust', '#b5502b'], ['mustard', '#c99a2e'], ['terracotta', '#c0674a'], ['coral', '#e07a5f']],
  cool: [['navy', '#23395b'], ['teal', '#2a7f7f'], ['lavender', '#9b8fc9'], ['slate', '#5b6f8f']],
  neutral: [['beige', '#d9cdb6'], ['grey', '#8a8a8a'], ['black', '#222222'], ['cream', '#efe6d2']],
  bright: [['pink', '#ff2e93'], ['lime', '#9be22d'], ['electric blue', '#1e6bff'], ['yellow', '#ffd400']],
};

const SHAPES = {
  top: 'M170 60 Q200 88 230 60 L290 80 L350 150 L312 182 L280 150 L280 420 L120 420 L120 150 L88 182 L50 150 L110 80 Z',
  outerwear: 'M170 50 L200 120 L230 50 L295 70 L360 330 L320 345 L285 170 L285 440 L115 440 L115 170 L80 345 L40 330 L105 70 Z',
  dress: 'M165 50 Q200 82 235 50 L265 60 L255 170 L240 200 L330 440 L70 440 L160 200 L145 170 L135 60 Z',
  bottom: 'M120 50 L280 50 L300 440 L215 440 L200 170 L185 440 L100 440 Z',
};
const DETAILS = {
  top: '',
  outerwear: '<line x1="200" y1="120" x2="200" y2="440" stroke="#0004" stroke-width="3"/><circle cx="210" cy="200" r="5" fill="#0006"/><circle cx="210" cy="280" r="5" fill="#0006"/><circle cx="210" cy="360" r="5" fill="#0006"/>',
  dress: '<path d="M160 200 Q200 215 240 200" stroke="#0004" stroke-width="4" fill="none"/>',
  bottom: '<rect x="120" y="50" width="160" height="18" fill="#0003"/>',
};

function patternDef(kind, base, accent) {
  if (kind === 'stripes') return `<pattern id="p" width="24" height="24" patternUnits="userSpaceOnUse"><rect width="24" height="24" fill="${base}"/><rect width="24" height="7" fill="${accent}"/></pattern>`;
  if (kind === 'dots') return `<pattern id="p" width="28" height="28" patternUnits="userSpaceOnUse"><rect width="28" height="28" fill="${base}"/><circle cx="14" cy="14" r="5" fill="${accent}"/></pattern>`;
  return `<pattern id="p" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" fill="${base}"/></pattern>`;
}

export function garmentSvg({ category, base, accent, pattern }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="480" viewBox="0 0 400 480">
<defs>${patternDef(pattern, base, accent)}</defs>
<rect width="400" height="480" fill="#f4f4f2"/>
<path d="${SHAPES[category]}" fill="url(#p)" stroke="#00000033" stroke-width="2"/>
${DETAILS[category]}
</svg>`;
}

export function personSvg() {
  // A simple mannequin, front view, arms slightly away from the body.
  const skin = '#c8a68a', suit = '#bfc3c7';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="640" viewBox="0 0 400 640">
<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9eef2"/><stop offset="1" stop-color="#cfd6dc"/></linearGradient></defs>
<rect width="400" height="640" fill="url(#bg)"/>
<rect x="0" y="590" width="400" height="50" fill="#b9c0c6"/>
<g stroke-linecap="round" fill="none">
  <line x1="150" y1="160" x2="118" y2="260" stroke="${suit}" stroke-width="34"/>
  <line x1="118" y1="260" x2="108" y2="350" stroke="${suit}" stroke-width="30"/>
  <line x1="250" y1="160" x2="282" y2="260" stroke="${suit}" stroke-width="34"/>
  <line x1="282" y1="260" x2="292" y2="350" stroke="${suit}" stroke-width="30"/>
  <line x1="172" y1="330" x2="166" y2="455" stroke="${suit}" stroke-width="44"/>
  <line x1="166" y1="455" x2="166" y2="575" stroke="${suit}" stroke-width="36"/>
  <line x1="228" y1="330" x2="234" y2="455" stroke="${suit}" stroke-width="44"/>
  <line x1="234" y1="455" x2="234" y2="575" stroke="${suit}" stroke-width="36"/>
</g>
<circle cx="106" cy="365" r="14" fill="${skin}"/><circle cx="294" cy="365" r="14" fill="${skin}"/>
<path d="M140 145 Q200 130 260 145 L258 250 L250 340 L150 340 L142 250 Z" fill="${suit}"/>
<rect x="186" y="105" width="28" height="35" fill="${skin}"/>
<ellipse cx="200" cy="78" rx="34" ry="42" fill="${skin}"/>
<path d="M166 70 Q170 30 200 32 Q232 30 234 70 Q226 50 200 50 Q176 50 166 70 Z" fill="#4a3426"/>
<ellipse cx="166" cy="588" rx="26" ry="10" fill="#555"/><ellipse cx="234" cy="588" rx="26" ry="10" fill="#555"/>
</svg>`;
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

async function writePng(svg, file) {
  await sharp(Buffer.from(svg)).png().toFile(file);
}

/** Create gallery, catalog and sample photo if they do not exist yet. */
export async function ensureSeedAssets() {
  for (const d of [PATHS.gallery, PATHS.catalog, PATHS.samples, PATHS.uploads, PATHS.results, PATHS.runs]) fs.mkdirSync(d, { recursive: true });

  const catalogMeta = path.join(PATHS.catalog, 'catalog.json');
  if (!fs.existsSync(catalogMeta)) {
    const items = [];
    const patterns = ['plain', 'stripes', 'dots'];
    for (const category of CATEGORIES) {
      for (const palette of PALETTES) {
        for (let v = 0; v < 2; v++) {
          const [cname, base] = COLORS[palette][v * 2 % 4 + (CATEGORIES.indexOf(category) % 2)];
          const accent = COLORS[palette][(v * 2 + 3) % 4][1];
          const pattern = patterns[(v + CATEGORIES.indexOf(category)) % 3];
          const id = `c-${category}-${palette}-${v}`;
          await writePng(garmentSvg({ category, base, accent, pattern }), path.join(PATHS.catalog, `${id}.png`));
          items.push({ id, file: `${id}.png`, category, palette, name: `${cname} ${pattern === 'plain' ? '' : pattern + ' '}${category}`.replace(/\s+/g, ' ') });
        }
      }
    }
    fs.writeFileSync(catalogMeta, JSON.stringify(items, null, 2));
  }

  const galleryMeta = path.join(PATHS.gallery, 'gallery.json');
  if (!fs.existsSync(galleryMeta)) {
    const rnd = seeded(7);
    const items = [];
    const patterns = ['plain', 'stripes', 'dots'];
    for (let i = 0; i < 16; i++) {
      const category = CATEGORIES[i % 4];
      const palette = PALETTES[Math.floor(rnd() * 4)];
      const [cname, base] = COLORS[palette][Math.floor(rnd() * 4)];
      const accent = COLORS[PALETTES[Math.floor(rnd() * 4)]][Math.floor(rnd() * 4)][1];
      const pattern = patterns[Math.floor(rnd() * 3)];
      const id = `g-${String(i).padStart(2, '0')}`;
      await writePng(garmentSvg({ category, base, accent, pattern }), path.join(PATHS.gallery, `${id}.png`));
      items.push({ id, file: `${id}.png`, name: `${cname} ${pattern === 'plain' ? '' : pattern + ' '}${category}`.replace(/\s+/g, ' ') });
    }
    fs.writeFileSync(galleryMeta, JSON.stringify(items, null, 2));
  }

  const sample = path.join(PATHS.samples, 'mannequin.png');
  if (!fs.existsSync(sample)) await writePng(personSvg(), sample);
}
