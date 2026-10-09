// robot_images: the initial collection. With no images supplied by the design, a set of procedural
// SVG robots spanning machine-like to human-like appearances is generated on first start.
// Researchers can add their own images through the UI.
import fs from 'node:fs';
import path from 'node:path';
import { IMAGE_DIR } from './store.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const NAMES = ['Bolt', 'Pip', 'Atlas', 'Nova', 'Clank', 'Mira', 'Rook', 'Tess', 'Gizmo', 'Ada', 'Brick', 'Lumi'];
const PALETTE = ['#9aa5b1', '#e0b04a', '#5b8def', '#e26d5a', '#6bbf8a', '#b58ad8', '#f2f2f2', '#3d4450', '#f39bc2', '#7fd1d8'];

export function robotSvg(seed) {
  const r = rng(seed * 7919 + 13);
  const human = r(); // 0 = machine-like, 1 = human-like
  const color = PALETTE[Math.floor(r() * PALETTE.length)];
  const accent = PALETTE[Math.floor(r() * PALETTE.length)];
  const headW = 70 + r() * 60, headH = 60 + r() * 60;
  const round = human * 40 + r() * 10;
  const eyeR = 6 + r() * 14, eyeGap = 18 + r() * 18;
  const tall = 60 + r() * 70;
  const hx = 100 - headW / 2, hy = 95 - headH;
  const antenna = r() < 0.5 && human < 0.6;
  const mouth = human > 0.45
    ? `<path d="M${100 - 14} ${hy + headH * 0.75} Q100 ${hy + headH * 0.75 + 10} ${100 + 14} ${hy + headH * 0.75}" stroke="#222" stroke-width="3" fill="none"/>`
    : `<rect x="${100 - 18}" y="${hy + headH * 0.7}" width="36" height="8" fill="#222"/>` +
      [0, 1, 2, 3].map((i) => `<line x1="${82 + i * 12}" y1="${hy + headH * 0.7}" x2="${82 + i * 12}" y2="${hy + headH * 0.7 + 8}" stroke="${color}" stroke-width="2"/>`).join('');
  const eyes = [-1, 1].map((s) => (human > 0.5
    ? `<ellipse cx="${100 + s * eyeGap}" cy="${hy + headH * 0.42}" rx="${eyeR}" ry="${eyeR * 0.8}" fill="#fff" stroke="#222" stroke-width="2"/><circle cx="${100 + s * eyeGap}" cy="${hy + headH * 0.42}" r="${eyeR * 0.45}" fill="#222"/>`
    : `<rect x="${100 + s * eyeGap - eyeR}" y="${hy + headH * 0.42 - eyeR / 2}" width="${eyeR * 2}" height="${eyeR}" fill="${accent}" stroke="#222" stroke-width="2"/>`)).join('');
  const arms = human > 0.3
    ? `<rect x="${100 - headW / 2 - 18}" y="110" width="14" height="${tall * 0.8}" rx="7" fill="${color}" stroke="#222" stroke-width="2"/><rect x="${100 + headW / 2 + 4}" y="110" width="14" height="${tall * 0.8}" rx="7" fill="${color}" stroke="#222" stroke-width="2"/>`
    : `<line x1="${100 - headW / 2}" y1="120" x2="${100 - headW / 2 - 28}" y2="${120 + tall * 0.5}" stroke="#222" stroke-width="5"/><line x1="${100 + headW / 2}" y1="120" x2="${100 + headW / 2 + 28}" y2="${120 + tall * 0.5}" stroke="#222" stroke-width="5"/>`;
  const base = human > 0.55
    ? `<rect x="80" y="${105 + tall}" width="14" height="${190 - 105 - tall}" fill="${color}" stroke="#222" stroke-width="2"/><rect x="106" y="${105 + tall}" width="14" height="${190 - 105 - tall}" fill="${color}" stroke="#222" stroke-width="2"/>`
    : `<circle cx="78" cy="${Math.min(185, 112 + tall)}" r="10" fill="#333"/><circle cx="122" cy="${Math.min(185, 112 + tall)}" r="10" fill="#333"/>`;
  // fit the drawing: square viewBox around the robot's vertical extent
  const top = Math.min(0, hy - (antenna ? 30 : 8));
  const bottom = Math.max(200, 100 + tall + 14, 125 + tall);
  const size = bottom - top;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${100 - size / 2} ${top} ${size} ${size}" width="200" height="200">
<rect x="${100 - size / 2}" y="${top}" width="${size}" height="${size}" fill="#fbfaf7"/>
${antenna ? `<line x1="100" y1="${hy}" x2="100" y2="${hy - 18}" stroke="#222" stroke-width="3"/><circle cx="100" cy="${hy - 20}" r="5" fill="${accent}"/>` : ''}
${arms}${base}
<rect x="${100 - headW / 2 + 5}" y="100" width="${headW - 10}" height="${tall}" rx="${round / 2}" fill="${color}" stroke="#222" stroke-width="2.5"/>
<rect x="${hx}" y="${hy}" width="${headW}" height="${headH}" rx="${round}" fill="${color}" stroke="#222" stroke-width="2.5"/>
${eyes}${mouth}
${human < 0.4 ? `<circle cx="100" cy="${100 + tall / 2}" r="8" fill="${accent}" stroke="#222" stroke-width="2"/>` : ''}
</svg>`;
}

export function ensureDefaultRobots(db) {
  if (db.robot_images.length) return false;
  NAMES.forEach((name, i) => {
    const file = `robot_${String(i + 1).padStart(2, '0')}.svg`;
    fs.writeFileSync(path.join(IMAGE_DIR, file), robotSvg(i + 1));
    db.robot_images.push({ id: `robot_${i + 1}`, name, file });
  });
  return true;
}
