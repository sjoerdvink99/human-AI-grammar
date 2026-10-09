// Deterministic parametric renderer for the seed car_images dataset (side view, front faces right).
import type { CarSpec } from '../shared/types.ts';

const CABIN: Record<CarSpec['body'], [number, number, number, number] | null> = {
  sedan: [0.18, 0.32, 0.58, 0.72],
  coupe: [0.12, 0.36, 0.54, 0.7],
  hatchback: [0.08, 0.14, 0.55, 0.7],
  wagon: [0.06, 0.1, 0.58, 0.72],
  suv: [0.06, 0.1, 0.6, 0.74],
  van: [0.03, 0.05, 0.78, 0.9],
  pickup: [0.38, 0.42, 0.62, 0.74],
  roadster: null,
};

export const VIEW_W = 400;
export const VIEW_H = 240;

export function renderCarSvg(s: CarSpec): string {
  const ground = 200;
  const L = 300 * s.length;
  const x0 = (VIEW_W - L) / 2;
  const x1 = x0 + L;
  const r = 26 * s.wheel;
  const sillY = ground - r * 0.45 - 12 * s.stance;
  const bodyH = s.body === 'van' ? 52 : s.body === 'suv' || s.body === 'pickup' ? 46 : s.body === 'roadster' ? 30 : 36;
  const beltY = sillY - bodyH;
  const cabinH = (s.body === 'van' ? 50 : s.body === 'suv' ? 46 : s.body === 'coupe' ? 30 : 38) * s.roof;
  const roofY = beltY - cabinH;
  const parts: string[] = [];
  parts.push(`<ellipse cx="${VIEW_W / 2}" cy="${ground + 4}" rx="${L / 2 + 10}" ry="7" fill="#000" opacity="0.18"/>`);
  // cabin
  const c = CABIN[s.body];
  if (c) {
    const [a, b, cc, d] = c.map((f) => x0 + f * L);
    parts.push(`<path d="M${a},${beltY + 2} L${b},${roofY + 6} Q${b + 4},${roofY} ${b + 14},${roofY} L${cc - 10},${roofY} Q${cc - 2},${roofY} ${cc + 4},${roofY + 6} L${d},${beltY + 2} Z" fill="${s.color}"/>`);
    const inset = 5;
    parts.push(`<path d="M${a + inset * 1.6},${beltY} L${b + inset * 0.8},${roofY + inset + 3} L${cc - inset * 0.6},${roofY + inset + 3} L${d - inset * 1.6},${beltY} Z" fill="#a9c9dc" stroke="#33414a" stroke-width="1"/>`);
    const pillar = (b + cc) / 2 + (s.body === 'van' ? 40 : 0);
    parts.push(`<line x1="${pillar}" y1="${roofY + inset + 3}" x2="${pillar}" y2="${beltY}" stroke="${s.color}" stroke-width="4"/>`);
  } else {
    // roadster: windshield only
    const ws = x0 + 0.56 * L;
    parts.push(`<path d="M${ws},${beltY} L${ws - 14},${beltY - 22} L${ws - 10},${beltY - 22} L${ws + 6},${beltY} Z" fill="#a9c9dc" stroke="#33414a" stroke-width="1"/>`);
    parts.push(`<path d="M${x0 + 0.3 * L},${beltY} q14,-12 30,0" fill="#33414a"/>`);
  }
  if (s.body === 'pickup') {
    parts.push(`<rect x="${x0 + 4}" y="${beltY - 6}" width="${0.34 * L}" height="6" fill="${s.accent}"/>`);
  }
  // body
  const nose = s.body === 'van' || s.body === 'suv' ? 14 : 30;
  parts.push(
    `<path d="M${x0 + 8},${sillY} Q${x0},${sillY} ${x0},${sillY - 10} L${x0 + 2},${beltY + 6} Q${x0 + 4},${beltY} ${x0 + 16},${beltY} L${x1 - nose},${beltY + 4} Q${x1 - 4},${beltY + 8} ${x1},${beltY + 24} L${x1},${sillY - 8} Q${x1},${sillY} ${x1 - 8},${sillY} Z" fill="${s.color}" stroke="#1d1d1d" stroke-width="1.2"/>`,
  );
  const mid = beltY + (sillY - beltY) * 0.45;
  parts.push(`<line x1="${x0 + 6}" y1="${mid}" x2="${x1 - 6}" y2="${mid + 2}" stroke="${s.accent}" stroke-width="3" opacity="0.9"/>`);
  // lights
  const ly = beltY + Math.min(14, (sillY - beltY) * 0.35);
  if (s.lights === 'round') parts.push(`<circle cx="${x1 - 9}" cy="${ly}" r="6" fill="#fff6c8" stroke="#333"/>`);
  else if (s.lights === 'slim') parts.push(`<rect x="${x1 - 26}" y="${ly - 2}" width="24" height="4" rx="2" fill="#fff6c8" stroke="#333" stroke-width="0.8"/>`);
  else parts.push(`<rect x="${x1 - 16}" y="${ly - 5}" width="13" height="10" fill="#fff6c8" stroke="#333"/>`);
  parts.push(`<rect x="${x0 + 1}" y="${beltY + 6}" width="6" height="${s.lights === 'slim' ? 4 : 9}" fill="#c0262d"/>`);
  if (s.grille !== 'none') {
    const gh = s.grille === 'wide' ? (sillY - beltY) * 0.45 : 9;
    parts.push(`<rect x="${x1 - 5}" y="${sillY - 8 - gh}" width="5" height="${gh}" fill="#222"/>`);
  }
  // wheels
  const wf = s.body === 'van' ? 0.86 : 0.8;
  const wr = s.body === 'van' ? 0.14 : 0.2;
  for (const f of [wr, wf]) {
    const cx = x0 + f * L;
    const cy = ground - r;
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${r + 4}" fill="#2a2a2a"/>`);
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="#151515"/>`);
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${r * 0.58}" fill="#c9c9c9" stroke="${s.accent}" stroke-width="2"/>`);
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${r * 0.15}" fill="#555"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_W} ${VIEW_H}" width="${VIEW_W}" height="${VIEW_H}"><rect width="${VIEW_W}" height="${VIEW_H}" fill="#f4f1ec"/>${parts.join('')}</svg>`;
}
