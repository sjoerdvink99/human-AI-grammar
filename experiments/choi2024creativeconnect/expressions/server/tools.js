// Deterministic tool steps (tool_1 … tool_4).
import sharp from 'sharp';
import fs from 'node:fs';
import { filePath, id } from './store.js';

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));

export function normBox(b) {
  const x = clamp01(b.x), y = clamp01(b.y);
  const w = Math.max(0.02, Math.min(1 - x, clamp01(b.w)));
  const h = Math.max(0.02, Math.min(1 - y, clamp01(b.h)));
  return { x: round(x), y: round(y), w: round(w), h: round(h) };
}
const round = (v) => Math.round(v * 1000) / 1000;

/** tool_1 decompose: reference_image_1 -> image_patches_1* (2x2 grid + centre crop). */
export async function tool1Decompose(refFile) {
  const img = sharp(filePath(refFile));
  const { width, height } = await img.metadata();
  const regions = [
    { x: 0, y: 0, w: 0.5, h: 0.5 },
    { x: 0.5, y: 0, w: 0.5, h: 0.5 },
    { x: 0, y: 0.5, w: 0.5, h: 0.5 },
    { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
    { x: 0.25, y: 0.25, w: 0.5, h: 0.5 },
  ];
  const patches = [];
  for (const r of regions) {
    const name = `${id('patch')}.png`;
    await sharp(filePath(refFile))
      .extract({ left: Math.floor(r.x * width), top: Math.floor(r.y * height), width: Math.floor(r.w * width), height: Math.floor(r.h * height) })
      .png()
      .toFile(filePath(name));
    patches.push({ file: name, box: r });
  }
  return patches;
}

/** tool_2 extract: segments_1* -> arrangement_1 (label-free boxes, largest first, at most 6). */
export function tool2ExtractArrangement(segments) {
  const boxes = segments
    .map((s) => normBox(s))
    .sort((a, b) => b.w * b.h - a.w * a.h)
    .slice(0, 6)
    .map((b, i) => ({ slot: i + 1, ...b }));
  return { boxes };
}

/** Crop a segment out of the reference, used as the visual on a mood-board card. */
export async function cropSegment(refFile, seg) {
  const { width, height } = await sharp(filePath(refFile)).metadata();
  const b = normBox(seg);
  const name = `${id('crop')}.png`;
  await sharp(filePath(refFile))
    .extract({
      left: Math.floor(b.x * width), top: Math.floor(b.y * height),
      width: Math.max(1, Math.floor(b.w * width)), height: Math.max(1, Math.floor(b.h * height)),
    })
    .resize({ width: 160, height: 160, fit: 'inside' })
    .png()
    .toFile(filePath(name));
  return name;
}

/**
 * tool_4 compose: selected_keywords + mood_board_n -> mood_board_n+1.
 * Keeps existing cards where the user put them; adds a card for every newly selected keyword
 * in the next free grid cell; drops cards whose keyword is no longer selected.
 */
export function tool4Compose(moodBoard, selectedKeywords, extras = {}) {
  const keep = moodBoard.items.filter((it) => selectedKeywords.some((k) => k.text === it.keyword));
  const have = new Set(keep.map((it) => it.keyword));
  const CELL_W = 170, CELL_H = 130, COLS = 4;
  const taken = new Set(keep.map((it) => `${Math.round(it.x / CELL_W)},${Math.round(it.y / CELL_H)}`));
  let cell = 0;
  const nextFree = () => {
    for (;;) {
      const cx = cell % COLS, cy = Math.floor(cell / COLS);
      cell++;
      if (!taken.has(`${cx},${cy}`)) { taken.add(`${cx},${cy}`); return { x: cx * CELL_W + 10, y: cy * CELL_H + 10 }; }
    }
  };
  const added = selectedKeywords
    .filter((k) => !have.has(k.text))
    .map((k) => ({ id: id('card'), keyword: k.text, source: k.source, refId: k.refId || null, crop: extras[k.text] || null, ...nextFree() }));
  return { version: moodBoard.version + 1, items: [...keep, ...added] };
}

/** tool_3 expand: selected_arrangement_1 -> layout_variants_1* (original, mirrored, scaled, shifted). */
export function tool3ExpandLayouts(arrangement) {
  const base = arrangement.boxes.map(normBox);
  const mirror = base.map((b) => normBox({ ...b, x: 1 - b.x - b.w }));
  const cx = 0.5, cy = 0.5;
  const zoom = base.map((b) => normBox({ x: cx + (b.x - cx) * 0.8, y: cy + (b.y - cy) * 0.8, w: b.w * 0.8, h: b.h * 0.8 }));
  const shift = base.map((b, i) => normBox({ ...b, x: b.x + (i % 2 ? -0.06 : 0.06), y: b.y + (i % 2 ? 0.05 : -0.05) }));
  return [
    { id: 'original', name: 'Original', boxes: base },
    { id: 'mirrored', name: 'Mirrored', boxes: mirror },
    { id: 'tightened', name: 'Tightened', boxes: zoom },
    { id: 'shifted', name: 'Shifted', boxes: shift },
  ];
}

/** tool_3 select: layout_variants_1* minus the one used by the chosen idea -> alternate_layouts_1*. */
export function tool3SelectAlternates(layoutVariants, usedId) {
  return layoutVariants.filter((v) => v.id !== usedId);
}

/** Validate & sanitise model-written SVG before it is stored and shown. */
export function sanitizeSvg(svg) {
  if (typeof svg !== 'string') throw new Error('svg is not a string');
  const start = svg.indexOf('<svg');
  const end = svg.lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error('output is not an SVG document');
  let s = svg.slice(start, end + 6);
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/(xlink:)?href="(?!#)[^"]*"/gi, '');
  if (!/xmlns=/.test(s)) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return s;
}

export function writeSvg(svg, prefix) {
  const name = `${id(prefix)}.svg`;
  fs.writeFileSync(filePath(name), svg);
  return name;
}
