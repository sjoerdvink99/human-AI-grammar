// r14: the furniture catalog. 12 categories x 5 styles, drawn procedurally as top-down SVG.
import { Asset, CATEGORIES, Category, STYLES, Style } from './types';

interface StyleKit { main: string; soft: string; wood: string; accent: string; radius: number; label: string; scale: number }

const KITS: Record<Style, StyleKit> = {
  modern: { main: '#5b6470', soft: '#cfd5dc', wood: '#2f2f33', accent: '#e0a526', radius: 2, label: 'Linea', scale: 1.0 },
  scandinavian: { main: '#d9d3c7', soft: '#f2efe8', wood: '#d8b98a', accent: '#8fb3a3', radius: 8, label: 'Fjord', scale: 0.95 },
  industrial: { main: '#6e5643', soft: '#a58a70', wood: '#3b3b3b', accent: '#b5651d', radius: 1, label: 'Foundry', scale: 1.05 },
  bohemian: { main: '#b5523b', soft: '#e7b77c', wood: '#8a5a32', accent: '#3f7f6e', radius: 10, label: 'Marrakesh', scale: 1.0 },
  traditional: { main: '#6b2f3a', soft: '#d8c7a6', wood: '#5a3a22', accent: '#b8963e', radius: 5, label: 'Heritage', scale: 1.1 },
};

const BASE: Record<Category, { w: number; d: number; h: number; name: string }> = {
  bed: { w: 160, d: 205, h: 50, name: 'Bed' },
  sofa: { w: 210, d: 90, h: 80, name: 'Sofa' },
  armchair: { w: 85, d: 85, h: 85, name: 'Armchair' },
  'coffee-table': { w: 110, d: 60, h: 42, name: 'Coffee table' },
  'dining-table': { w: 160, d: 90, h: 75, name: 'Dining table' },
  chair: { w: 48, d: 52, h: 85, name: 'Chair' },
  desk: { w: 130, d: 65, h: 75, name: 'Desk' },
  shelf: { w: 100, d: 35, h: 190, name: 'Bookshelf' },
  wardrobe: { w: 150, d: 60, h: 210, name: 'Wardrobe' },
  rug: { w: 200, d: 140, h: 1, name: 'Rug' },
  plant: { w: 50, d: 50, h: 120, name: 'Plant' },
  lamp: { w: 40, d: 40, h: 160, name: 'Floor lamp' },
};

const rect = (x: number, y: number, w: number, h: number, fill: string, r = 0, extra = '') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${extra}/>`;
const circle = (cx: number, cy: number, r: number, fill: string, extra = '') =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" ${extra}/>`;
const STROKE = 'stroke="#00000055" stroke-width="1.5"';

function draw(cat: Category, w: number, d: number, k: StyleKit): string {
  const r = k.radius;
  switch (cat) {
    case 'bed':
      return rect(0, 0, w, d, k.wood, r, STROKE) + rect(6, 22, w - 12, d - 28, k.soft, r) +
        rect(12, 6, w / 2 - 18, 22, '#ffffff', r) + rect(w / 2 + 6, 6, w / 2 - 18, 22, '#ffffff', r) +
        rect(6, d * 0.45, w - 12, d * 0.55 - 6, k.main, r);
    case 'sofa':
      return rect(0, 0, w, d, k.main, r, STROKE) + rect(18, 22, w - 36, d - 26, k.soft, r) +
        `<line x1="${w / 2}" y1="24" x2="${w / 2}" y2="${d - 6}" stroke="#00000033" stroke-width="2"/>` +
        rect(24, 28, 24, 24, k.accent, r);
    case 'armchair':
      return rect(0, 0, w, d, k.main, r * 1.5, STROKE) + rect(15, 20, w - 30, d - 24, k.soft, r);
    case 'coffee-table':
      return k.radius >= 8
        ? `<ellipse cx="${w / 2}" cy="${d / 2}" rx="${w / 2}" ry="${d / 2}" fill="${k.wood}" ${STROKE}/>` + circle(w / 2, d / 2, 8, k.accent)
        : rect(0, 0, w, d, k.wood, r, STROKE) + rect(w * 0.6, d * 0.25, 18, 12, k.accent, 1);
    case 'dining-table':
      return rect(0, 0, w, d, k.wood, r, STROKE) + rect(w / 2 - 20, d / 2 - 8, 40, 16, k.accent, 6);
    case 'chair':
      return rect(0, 0, w, d, k.wood, r, STROKE) + rect(4, 10, w - 8, d - 14, k.main, r) + rect(0, 0, w, 8, k.wood, r);
    case 'desk':
      return rect(0, 0, w, d, k.wood, r, STROKE) + rect(w * 0.3, 6, w * 0.4, 6, '#222', 1) + rect(w - 30, d - 25, 18, 14, k.accent, 2);
    case 'shelf':
      return rect(0, 0, w, d, k.wood, r / 2, STROKE) +
        [0.2, 0.4, 0.6, 0.8].map((f, i) => rect(w * f - 8, 6, 12, d - 12, i % 2 ? k.accent : k.main, 1)).join('');
    case 'wardrobe':
      return rect(0, 0, w, d, k.wood, r / 2, STROKE) +
        `<line x1="${w / 2}" y1="0" x2="${w / 2}" y2="${d}" stroke="#00000066" stroke-width="2"/>` +
        circle(w / 2 - 8, d - 10, 3, k.accent) + circle(w / 2 + 8, d - 10, 3, k.accent);
    case 'rug':
      return rect(0, 0, w, d, k.soft, r, STROKE) + rect(12, 12, w - 24, d - 24, 'none', r, `stroke="${k.main}" stroke-width="6"`) +
        rect(30, 30, w - 60, d - 60, 'none', r, `stroke="${k.accent}" stroke-width="3" stroke-dasharray="8 6"`);
    case 'plant':
      return circle(w / 2, d / 2, w / 2 - 2, k.wood, STROKE) +
        [0, 1, 2, 3, 4, 5].map((i) => {
          const a = (i / 6) * Math.PI * 2;
          return `<ellipse cx="${w / 2 + Math.cos(a) * 12}" cy="${d / 2 + Math.sin(a) * 12}" rx="11" ry="6" transform="rotate(${(a * 180) / Math.PI} ${w / 2 + Math.cos(a) * 12} ${d / 2 + Math.sin(a) * 12})" fill="#3f8f4a"/>`;
        }).join('') + circle(w / 2, d / 2, 6, '#2f6f3a');
    case 'lamp':
      return circle(w / 2, d / 2, w / 2 - 2, k.soft, STROKE) + circle(w / 2, d / 2, w / 4, k.accent) + circle(w / 2, d / 2, 3, k.wood);
  }
}

function makeAsset(cat: Category, style: Style): Asset {
  const k = KITS[style];
  const b = BASE[cat];
  const w = Math.round(b.w * k.scale);
  const d = Math.round(b.d * k.scale);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 ${w + 4} ${d + 4}" width="${w + 4}" height="${d + 4}">${draw(cat, w, d, k)}</svg>`;
  const color = cat === 'rug' ? k.soft : ['bed', 'sofa', 'armchair'].includes(cat) ? k.main : cat === 'plant' ? '#3f8f4a' : cat === 'lamp' ? k.accent : k.wood;
  return { id: `${style}-${cat}`, name: `${k.label} ${b.name}`, category: cat, style, width: w, depth: d, height: b.h, color, svg };
}

export const CATALOG: Asset[] = STYLES.flatMap((s) => CATEGORIES.map((c) => makeAsset(c, s)));

export const assetById = (id: string): Asset | undefined => CATALOG.find((a) => a.id === id);

export const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
