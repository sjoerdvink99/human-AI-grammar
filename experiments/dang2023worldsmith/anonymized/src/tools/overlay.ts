// P8 [human compose] support: build r19 composite SVG from r3 (base) and r18 (pasted image) placed at a box.
import type { Rect, Visual } from '../../shared/types.ts';
import { SIZE, nestSvg } from '../../shared/svg.ts';
import { uid } from '../util.ts';

function asNested(v: Visual, box: Rect, prefix: string): string {
  if (v.kind === 'svg') return nestSvg(v.svg, box, prefix);
  return `<image href="${v.dataUrl}" x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" preserveAspectRatio="none"/>`;
}

export function composeOverlay(base: Visual, overlay: Visual, box: Rect): Visual {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}">` +
    asNested(base, { x: 0, y: 0, w: SIZE, h: SIZE }, 'base_') +
    asNested(overlay, box, 'paste_') +
    `</svg>`;
  return { id: uid(), kind: 'svg', svg, label: 'composite' };
}
