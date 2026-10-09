// Initial content: robot_images_1 (procedurally drawn), sentences_1, literature_labels_1.
import fs from 'node:fs';
import path from 'node:path';
import { IMAGE_DIR, type DB } from './store.ts';
import { initialConfig } from './matching.ts';

export const SENTENCES = [
  'Hello, it is nice to meet you.',
  'I can help you find your way around the building.',
  'Please let me know if you need anything else.',
  'The weather today looks sunny and warm.',
];

/** Perceptual attributes of robots and voices from prior HRI / voice research (common descriptors). */
export const LITERATURE_LABELS = [
  'friendly', 'warm', 'competent', 'intelligent', 'trustworthy', 'humanlike', 'machinelike', 'artificial',
  'natural', 'cute', 'childlike', 'mature', 'masculine', 'feminine', 'calm', 'energetic', 'aggressive',
  'threatening', 'creepy', 'eerie', 'pleasant', 'likeable', 'kind', 'cold', 'happy', 'sad', 'serious',
  'playful', 'confident', 'shy', 'polite', 'authoritative', 'small', 'large', 'heavy', 'light', 'strong',
  'fast', 'slow', 'robotic', 'deep', 'high-pitched', 'smooth', 'rough', 'clear', 'monotone', 'expressive',
  'old', 'young', 'futuristic', 'industrial', 'toy-like', 'helpful', 'curious',
];

const NAMES = ['Bolt', 'Pip', 'Atlas', 'Nova', 'Gizmo', 'Rook', 'Tess', 'Moxie', 'Brick', 'Echo', 'Sprocket', 'Luma'];

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const PALETTE = [
  ['#9aa5b1', '#52606d'], ['#f0b429', '#8d2b0b'], ['#e12d39', '#610316'], ['#2bb0ed', '#035388'],
  ['#ffffff', '#3e4c59'], ['#3ebd93', '#014d40'], ['#9446ed', '#240754'], ['#f7d070', '#513c06'],
  ['#323f4b', '#cbd2d9'], ['#ef8e58', '#841003'], ['#bae3ff', '#0b69a3'], ['#e4e7eb', '#e12d39'],
];

/** Draw one robot as SVG; parameters vary size, shape, proportions and colours. */
export function robotSvg(i: number): string {
  const r = rng(1000 + i * 7919);
  const [fill, accent] = PALETTE[i % PALETTE.length];
  const tall = 0.6 + r() * 0.8; // body height factor
  const wide = 0.6 + r() * 0.7;
  const bodyW = 90 * wide;
  const bodyH = 90 * tall;
  const headW = 50 + r() * 60;
  const headH = 40 + r() * 40;
  const roundness = r();
  const cx = 150;
  const groundY = 280;
  const legs = r() < 0.5 ? 'wheels' : r() < 0.5 ? 'legs' : 'base';
  const legH = legs === 'legs' ? 40 + r() * 30 : legs === 'wheels' ? 22 : 18;
  const bodyY = groundY - legH - bodyH;
  const headY = bodyY - headH - 6;
  const eyeStyle = Math.floor(r() * 4);
  const antenna = r() < 0.55;
  const arms = r() < 0.75;
  const parts: string[] = [];
  parts.push(`<rect width="300" height="300" fill="#f5f7fa"/>`);
  parts.push(`<ellipse cx="${cx}" cy="${groundY + 4}" rx="${bodyW * 0.7}" ry="6" fill="#d9e2ec"/>`);
  // locomotion
  if (legs === 'wheels') {
    parts.push(`<circle cx="${cx - bodyW / 3}" cy="${groundY - 11}" r="12" fill="${accent}"/><circle cx="${cx + bodyW / 3}" cy="${groundY - 11}" r="12" fill="${accent}"/>`);
  } else if (legs === 'legs') {
    parts.push(`<rect x="${cx - bodyW / 4 - 7}" y="${groundY - legH}" width="14" height="${legH}" fill="${accent}"/><rect x="${cx + bodyW / 4 - 7}" y="${groundY - legH}" width="14" height="${legH}" fill="${accent}"/>`);
    parts.push(`<rect x="${cx - bodyW / 4 - 14}" y="${groundY - 8}" width="24" height="8" rx="3" fill="${accent}"/><rect x="${cx + bodyW / 4 - 10}" y="${groundY - 8}" width="24" height="8" rx="3" fill="${accent}"/>`);
  } else {
    parts.push(`<rect x="${cx - bodyW / 2 - 6}" y="${groundY - legH}" width="${bodyW + 12}" height="${legH}" rx="6" fill="${accent}"/>`);
  }
  // arms
  if (arms) {
    const ay = bodyY + 12;
    const len = 40 + r() * 40;
    parts.push(`<rect x="${cx - bodyW / 2 - 12}" y="${ay}" width="12" height="${len}" rx="6" fill="${accent}"/><rect x="${cx + bodyW / 2}" y="${ay}" width="12" height="${len}" rx="6" fill="${accent}"/>`);
  }
  // body
  parts.push(`<rect x="${cx - bodyW / 2}" y="${bodyY}" width="${bodyW}" height="${bodyH}" rx="${roundness * bodyW * 0.45}" fill="${fill}" stroke="${accent}" stroke-width="3"/>`);
  if (r() < 0.6) parts.push(`<rect x="${cx - bodyW / 4}" y="${bodyY + bodyH * 0.3}" width="${bodyW / 2}" height="${bodyH * 0.3}" rx="4" fill="${accent}" opacity="0.5"/>`);
  // neck + head
  parts.push(`<rect x="${cx - 8}" y="${headY + headH - 2}" width="16" height="10" fill="${accent}"/>`);
  const headRound = r();
  parts.push(`<rect x="${cx - headW / 2}" y="${headY}" width="${headW}" height="${headH}" rx="${headRound * headH * 0.5}" fill="${fill}" stroke="${accent}" stroke-width="3"/>`);
  const ey = headY + headH * 0.42;
  const ex = headW * 0.22;
  if (eyeStyle === 0) parts.push(`<circle cx="${cx - ex}" cy="${ey}" r="7" fill="${accent}"/><circle cx="${cx + ex}" cy="${ey}" r="7" fill="${accent}"/>`);
  else if (eyeStyle === 1) parts.push(`<rect x="${cx - headW * 0.35}" y="${ey - 6}" width="${headW * 0.7}" height="12" rx="6" fill="#102a43"/><circle cx="${cx}" cy="${ey}" r="4" fill="#e12d39"/>`);
  else if (eyeStyle === 2) parts.push(`<circle cx="${cx - ex}" cy="${ey}" r="11" fill="#fff" stroke="${accent}" stroke-width="2"/><circle cx="${cx + ex}" cy="${ey}" r="11" fill="#fff" stroke="${accent}" stroke-width="2"/><circle cx="${cx - ex}" cy="${ey}" r="5" fill="#102a43"/><circle cx="${cx + ex}" cy="${ey}" r="5" fill="#102a43"/>`);
  else parts.push(`<rect x="${cx - ex - 8}" y="${ey - 3}" width="16" height="6" fill="${accent}"/><rect x="${cx + ex - 8}" y="${ey - 3}" width="16" height="6" fill="${accent}"/>`);
  if (r() < 0.6) parts.push(`<path d="M ${cx - headW * 0.18} ${headY + headH * 0.72} Q ${cx} ${headY + headH * (0.72 + r() * 0.15)} ${cx + headW * 0.18} ${headY + headH * 0.72}" stroke="${accent}" stroke-width="3" fill="none"/>`);
  if (antenna) parts.push(`<line x1="${cx}" y1="${headY}" x2="${cx}" y2="${headY - 22}" stroke="${accent}" stroke-width="3"/><circle cx="${cx}" cy="${headY - 25}" r="5" fill="#e12d39"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300" width="300" height="300">${parts.join('')}</svg>`;
}

export function seed(db: DB): void {
  if (db.robots.length > 0) return;
  NAMES.forEach((name, i) => {
    const id = `robot-${String(i + 1).padStart(2, '0')}`;
    fs.writeFileSync(path.join(IMAGE_DIR, `${id}.svg`), robotSvg(i));
    db.robots.push({ id, name, imageUrl: `/media/images/${id}.svg` });
    db.matchChains[id] = { robotId: id, config: initialConfig(), history: [], iteration: 0, done: false };
  });
  db.sentences = [...SENTENCES];
  db.literatureLabels = [...LITERATURE_LABELS];
}
