import { DIAOLOU_GROUP, DIAOLOU_H, DIAOLOU_W } from './diaolou';

export const CANVAS = { width: 960, height: 600 };

export interface TowerPlacement {
  /** x of the tower's centre on the canvas */
  x: number;
  /** y of the tower's base (ground line) on the canvas */
  y: number;
  /** uniform scale; 1 = 480px tall */
  scale: number;
  /** colour wash applied to the tower for light/atmosphere */
  tint: string;
  /** 0 … 0.5 */
  tintStrength: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Normalise a placement so the tower stays recognisable and on canvas. */
export function normalizePlacement(p: Partial<TowerPlacement>): TowerPlacement {
  const scale = clamp(Number(p.scale) || 0.8, 0.35, 1.15);
  const halfW = (DIAOLOU_W * scale) / 2;
  return {
    scale,
    x: clamp(Number(p.x) || CANVAS.width / 2, halfW, CANVAS.width - halfW),
    y: clamp(Number(p.y) || CANVAS.height - 40, DIAOLOU_H * scale * 0.6, CANVAS.height),
    tint: /^#[0-9a-fA-F]{6}$/.test(String(p.tint)) ? String(p.tint) : '#000000',
    tintStrength: clamp(Number(p.tintStrength) || 0, 0, 0.5),
  };
}

/** Remove anything executable or external from model-written SVG fragments. */
export function sanitizeSvgFragment(s: string): string {
  return s
    .replace(/<\?xml[^>]*>/gi, '')
    .replace(/<\/?svg[^>]*>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<(image|use|a|iframe|object|embed)\b[^>]*\/?>/gi, '')
    .replace(/<\/(image|use|a|iframe|object|embed)>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href)\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, 'none')
    .replace(/id="diaolou"/g, 'id="not-diaolou"');
}

/**
 * Compose a full scene: model- or code-painted background, the unaltered diaolou
 * at the given placement, then foreground elements in front of it.
 */
export function composeImageSvg(opts: {
  defs?: string;
  background: string;
  foreground?: string;
  tower: Partial<TowerPlacement>;
  sanitize?: boolean;
}): string {
  const t = normalizePlacement(opts.tower);
  const clean = opts.sanitize === false ? (s: string) => s : sanitizeSvgFragment;
  const tx = t.x - (DIAOLOU_W * t.scale) / 2;
  const ty = t.y - DIAOLOU_H * t.scale;
  // colour wash: flood with the tint, keep it only where the tower is opaque, lay it over the tower
  const tintFilter =
    t.tintStrength > 0
      ? `<filter id="tower-tint" x="0" y="0" width="1" height="1"><feFlood flood-color="${t.tint}" flood-opacity="${t.tintStrength}"/><feComposite in2="SourceGraphic" operator="in"/><feComposite in2="SourceGraphic" operator="over"/></filter>`
      : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CANVAS.width} ${CANVAS.height}" width="${CANVAS.width}" height="${CANVAS.height}">
<defs>${clean(opts.defs ?? '')}${tintFilter}</defs>
<g id="background">${clean(opts.background)}</g>
<g id="tower" transform="translate(${tx.toFixed(1)} ${ty.toFixed(1)}) scale(${t.scale.toFixed(3)})"${tintFilter ? ' filter="url(#tower-tint)"' : ''}>${DIAOLOU_GROUP}</g>
<g id="foreground">${clean(opts.foreground ?? '')}</g>
</svg>`;
}
