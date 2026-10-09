// Seed collection: procedurally drawn abstract images (r1) with captions (r2) and records (r3).
import type { Item } from '../shared/types.ts';

interface SeedSpec {
  id: string;
  bg: string;
  colors: string[];
  shapes: 'circles' | 'stripes' | 'grid' | 'waves' | 'shards';
  caption: string;
  record: Item['record'];
}

const SEEDS: SeedSpec[] = [
  { id: 'seed-dawn', bg: '#fbd38d', colors: ['#f6ad55', '#ed8936', '#fefcbf'], shapes: 'circles',
    caption: 'Soft overlapping suns rise over a pale horizon; warm, calm and open.',
    record: { title: 'Dawn Studies No. 1', creator: 'A. Rivera', year: 1962, medium: 'oil on canvas', style: 'colour field', keywords: ['sun', 'morning', 'warm', 'circle'] } },
  { id: 'seed-night', bg: '#1a202c', colors: ['#2c5282', '#4a5568', '#e2e8f0'], shapes: 'waves',
    caption: 'Slow dark waves under a sliver of moonlight; quiet and heavy.',
    record: { title: 'Nocturne for Harbour', creator: 'M. Okafor', year: 1958, medium: 'oil on canvas', style: 'tonalism', keywords: ['night', 'sea', 'moon', 'calm'] } },
  { id: 'seed-city', bg: '#e2e8f0', colors: ['#e53e3e', '#2b6cb0', '#f6e05e', '#1a202c'], shapes: 'grid',
    caption: 'A tight grid of primary colours pulses like traffic at rush hour.',
    record: { title: 'Broadway Pulse', creator: 'L. Varga', year: 1943, medium: 'oil on canvas', style: 'geometric abstraction', keywords: ['city', 'grid', 'rhythm', 'primary colours'] } },
  { id: 'seed-storm', bg: '#2d3748', colors: ['#a0aec0', '#f7fafc', '#4a5568', '#ecc94b'], shapes: 'shards',
    caption: 'Jagged shards of grey and a flash of yellow; tense, violent weather.',
    record: { title: 'Squall', creator: 'M. Okafor', year: 1961, medium: 'acrylic on board', style: 'abstract expressionism', keywords: ['storm', 'lightning', 'sea', 'tension'] } },
  { id: 'seed-meadow', bg: '#c6f6d5', colors: ['#38a169', '#68d391', '#faf089'], shapes: 'waves',
    caption: 'Rolling green bands dotted with yellow; a breezy summer field.',
    record: { title: 'Meadow in June', creator: 'A. Rivera', year: 1965, medium: 'gouache on paper', style: 'lyrical abstraction', keywords: ['field', 'summer', 'green', 'landscape'] } },
  { id: 'seed-ice', bg: '#ebf8ff', colors: ['#bee3f8', '#90cdf4', '#ffffff'], shapes: 'shards',
    caption: 'Pale crystalline fragments; cold, bright and still.',
    record: { title: 'Glacier Fragment', creator: 'H. Lind', year: 1974, medium: 'acrylic on canvas', style: 'minimalism', keywords: ['ice', 'cold', 'winter', 'crystal'] } },
  { id: 'seed-fire', bg: '#742a2a', colors: ['#e53e3e', '#ed8936', '#f6e05e'], shapes: 'stripes',
    caption: 'Vertical flames of red and orange climb the canvas; loud and hot.',
    record: { title: 'Pyre', creator: 'L. Varga', year: 1951, medium: 'oil on canvas', style: 'abstract expressionism', keywords: ['fire', 'heat', 'red', 'energy'] } },
  { id: 'seed-garden', bg: '#faf5ff', colors: ['#9f7aea', '#ed64a6', '#68d391'], shapes: 'circles',
    caption: 'Scattered blossoms of violet and pink drift across a light ground.',
    record: { title: 'Night Garden', creator: 'H. Lind', year: 1979, medium: 'watercolour', style: 'lyrical abstraction', keywords: ['flowers', 'garden', 'spring', 'circle'] } },
];

function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function drawSvg(s: SeedSpec): string {
  const r = rng(s.id);
  const W = 400, H = 300;
  const pick = () => s.colors[Math.floor(r() * s.colors.length)];
  const parts: string[] = [];
  if (s.shapes === 'circles')
    for (let i = 0; i < 14; i++)
      parts.push(`<circle cx="${r() * W}" cy="${r() * H}" r="${15 + r() * 70}" fill="${pick()}" opacity="${0.4 + r() * 0.5}"/>`);
  if (s.shapes === 'stripes')
    for (let x = 0; x < W; x += 12 + r() * 20)
      parts.push(`<rect x="${x}" y="${r() * 120}" width="${6 + r() * 16}" height="${H}" fill="${pick()}" opacity="${0.6 + r() * 0.4}"/>`);
  if (s.shapes === 'grid')
    for (let x = 0; x < W; x += 40)
      for (let y = 0; y < H; y += 40)
        if (r() > 0.35) parts.push(`<rect x="${x + 4}" y="${y + 4}" width="32" height="32" fill="${pick()}"/>`);
  if (s.shapes === 'waves')
    for (let k = 0; k < 7; k++) {
      const y0 = 40 + k * 38;
      let d = `M0 ${y0}`;
      for (let x = 0; x <= W; x += 50) d += ` Q ${x + 25} ${y0 + (r() - 0.5) * 60} ${x + 50} ${y0}`;
      parts.push(`<path d="${d} L ${W} ${H} L 0 ${H} Z" fill="${pick()}" opacity="0.55"/>`);
    }
  if (s.shapes === 'shards')
    for (let i = 0; i < 18; i++) {
      const pts = Array.from({ length: 3 }, () => `${r() * W},${r() * H}`).join(' ');
      parts.push(`<polygon points="${pts}" fill="${pick()}" opacity="${0.5 + r() * 0.5}"/>`);
    }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${s.bg}"/>${parts.join('')}</svg>`;
}

export function seedItems(writeFile: (name: string, data: string) => string): Item[] {
  return SEEDS.map((s) => ({
    id: s.id,
    image: writeFile(`${s.id}.svg`, drawSvg(s)),
    caption: s.caption,
    record: s.record,
    soundIds: [],
  }));
}

/** r12 — standard perceptual descriptor vocabulary (editable in process 4). */
export const SEED_VOCABULARY = [
  'bright', 'dark', 'warm', 'cold', 'calm', 'tense', 'happy', 'sad', 'busy', 'sparse', 'soft', 'harsh', 'heavy', 'light', 'natural', 'artificial',
];
