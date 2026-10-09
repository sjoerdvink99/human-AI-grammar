// SVG rendering of canvas elements, used by the canvas (on screen) and by the export (tool_3 translate),
// so what the user edits is exactly what gets exported.
import type { CanvasElement, Infographic, Palette } from '../../shared/types.ts';
import { chartSvg, esc } from './chartSvg.ts';
import { lineHeight, wrap, type Measure, measure } from './text.ts';

export function textSvg(el: CanvasElement, m: Measure = measure, inset = 0): string {
  const size = el.fontSize ?? 14;
  const family = el.fontFamily ?? 'Inter';
  const weight = el.fontWeight ?? 400;
  const lines = wrap(el.text ?? '', el.highlights, Math.max(10, el.w - 2 * inset), size, family, weight, m);
  const lh = lineHeight(size);
  const x = el.x + inset;
  const tspans = lines
    .map((line, i) => {
      const inner = line
        .map((s) =>
          s.hl
            ? `<tspan font-weight="700" fill="${el.highlightColor ?? el.fill}">${esc(s.text)}</tspan>`
            : esc(s.text),
        )
        .join('');
      return `<tspan x="${x}" y="${(el.y + inset + size * 0.95 + i * lh).toFixed(1)}">${inner || ' '}</tspan>`;
    })
    .join('');
  return `<text font-family="${esc(family)}, sans-serif" font-size="${size}" font-weight="${weight}" fill="${el.fill ?? '#000'}" xml:space="preserve">${tspans}</text>`;
}

/** Height a text element needs for its current content (used to auto-grow text boxes while editing). */
export function textNeededHeight(el: CanvasElement, m: Measure = measure, inset = 0) {
  const size = el.fontSize ?? 14;
  return wrap(el.text ?? '', el.highlights, Math.max(10, el.w - 2 * inset), size, el.fontFamily ?? 'Inter', el.fontWeight ?? 400, m).length * lineHeight(size) + 2 * inset;
}

function nestedSvg(svg: string, x: number, y: number, w: number, h: number) {
  return svg.replace(/^<svg/, `<svg x="${x}" y="${y}" width="${w}" height="${h}"`);
}

export function elementSvg(el: CanvasElement, pal: Palette, m: Measure = measure): string {
  switch (el.type) {
    case 'text':
      return textSvg(el, m);
    case 'annotation':
      return (
        `<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="8" fill="${el.stroke ?? pal.accent}" fill-opacity="0.14" stroke="${el.stroke ?? pal.accent}" stroke-width="1.5"/>` +
        textSvg(el, m, 10)
      );
    case 'rect':
      return `<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="${el.radius ?? 0}" fill="${el.fill ?? 'none'}"${el.stroke ? ` stroke="${el.stroke}" stroke-width="${el.strokeWidth ?? 1}"` : ''}/>`;
    case 'icon':
      return el.svg ? nestedSvg(el.svg, el.x, el.y, el.w, el.h) : '';
    case 'chart':
      return el.chart
        ? `<g transform="translate(${el.x},${el.y})">${chartSvg(el.chart, el.w, el.h, pal, el.fontFamily ?? 'Inter')}</g>`
        : '';
    case 'line': {
      const x2 = el.x2 ?? el.x;
      const y2 = el.y2 ?? el.y;
      const sw = el.strokeWidth ?? 2;
      let s = `<line x1="${el.x}" y1="${el.y}" x2="${x2}" y2="${y2}" stroke="${el.stroke ?? pal.muted}" stroke-width="${sw}"${el.dashed ? ' stroke-dasharray="6 5"' : ''} stroke-linecap="round"/>`;
      if (el.arrow) {
        const a = Math.atan2(y2 - el.y, x2 - el.x);
        const L = 8 + sw * 2;
        const p = (da: number) => `${(x2 - L * Math.cos(a + da)).toFixed(1)},${(y2 - L * Math.sin(a + da)).toFixed(1)}`;
        s += `<polygon points="${x2},${y2} ${p(0.45)} ${p(-0.45)}" fill="${el.stroke ?? pal.muted}"/>`;
      }
      return s;
    }
  }
}

const FONT_IMPORT =
  "@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;800&amp;family=Merriweather:wght@400;700&amp;family=Montserrat:wght@400;700;800&amp;family=Playfair+Display:wght@400;700&amp;family=Roboto+Slab:wght@400;700&amp;family=Lora:wght@400;700&amp;family=Oswald:wght@400;600&amp;family=Source+Sans+3:wght@400;600&amp;family=Poppins:wght@400;600;800&amp;family=Space+Grotesk:wght@400;700&amp;display=swap');";

/** tool_3 [translate]: infographic_2 → svg_file_1 (a standalone SVG document). */
export function exportSvg(info: Infographic, m: Measure = measure): string {
  const body = info.elements.map((e) => elementSvg(e, info.palette, m)).join('\n  ');
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${info.width}" height="${info.height}" viewBox="0 0 ${info.width} ${info.height}">
  <style>${FONT_IMPORT}</style>
  <rect width="100%" height="100%" fill="${info.background}"/>
  ${body}
</svg>`;
}
