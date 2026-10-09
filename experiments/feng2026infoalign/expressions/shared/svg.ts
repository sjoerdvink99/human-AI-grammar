import type { ChartSpec, Infographic, InfographicElement } from './types.ts';

// Shared SVG string renderers: used by the editing canvas, by blueprint thumbnails and by the SVG export.

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Truncate to fit a pixel width at a font size. */
const fit = (s: string, width: number, fontSize: number) => {
  const n = Math.max(3, Math.floor(width / (fontSize * 0.56)));
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};

const fmt = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString('en-US') : String(Math.round(v * 10) / 10));

/** Greedy word wrap using an average glyph width estimate. */
export function wrapText(text: string, width: number, fontSize: number): string[] {
  const maxChars = Math.max(4, Math.floor(width / (fontSize * 0.54)));
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if ((line + ' ' + word).trim().length > maxChars && line) {
        lines.push(line);
        line = word;
      } else line = (line + ' ' + word).trim();
    }
    lines.push(line);
  }
  return lines;
}

/** Largest font size <= max at which the longest word of a bold text fits in width. */
export function fitFontSize(text: string, width: number, max: number): number {
  const longest = Math.max(1, ...text.split(/\s+/).map((w) => w.length));
  return Math.max(12, Math.min(max, Math.floor(width / (longest * 0.62))));
}

export const textHeight = (text: string, width: number, fontSize: number) =>
  wrapText(text, width, fontSize).length * fontSize * 1.25;

export function chartSvg(spec: ChartSpec, w: number, h: number, palette: string[], textColor: string, font: string): string {
  const parts: string[] = [];
  const fontAttr = `font-family="${esc(font)}" fill="${textColor}"`;
  const titleH = spec.title ? 16 : 0;
  if (spec.title) parts.push(`<text x="0" y="12" font-size="12" font-weight="600" ${fontAttr}>${esc(spec.title)}</text>`);
  const top = titleH + 4;
  const ch = Math.max(20, h - top);
  const suffix = esc(spec.valueSuffix);
  const data = spec.data;
  if (spec.type === 'number') {
    const v = data[0];
    const size = Math.min(ch * 0.6, w / Math.max(3, (fmt(v.value) + spec.valueSuffix).length * 0.6));
    parts.push(
      `<text x="${w / 2}" y="${top + ch * 0.55}" text-anchor="middle" font-size="${size}" font-weight="800" font-family="${esc(font)}" fill="${palette[0]}">${esc(fmt(v.value))}${suffix}</text>`,
      `<text x="${w / 2}" y="${top + ch * 0.55 + size * 0.22 + 12}" text-anchor="middle" font-size="11" ${fontAttr}>${esc(v.label)}</text>`,
    );
  } else if (spec.type === 'pictogram') {
    const v = data[0].value;
    const total = v <= 10 ? 10 : 100;
    const filled = Math.round(v);
    const cols = total === 10 ? 10 : 20;
    const rows = total / cols;
    const cell = Math.min(w / cols, ch / rows);
    for (let i = 0; i < total; i++) {
      const cx = (i % cols) * cell + cell / 2;
      const cy = top + Math.floor(i / cols) * cell + cell / 2;
      parts.push(`<circle cx="${cx}" cy="${cy}" r="${cell * 0.38}" fill="${i < filled ? palette[0] : palette[4]}" fill-opacity="${i < filled ? 1 : 0.35}"/>`);
    }
  } else if (spec.type === 'pie') {
    const total = data.reduce((s, d) => s + Math.max(0, d.value), 0) || 1;
    const legendW = Math.min(150, w * 0.5);
    const r = Math.min((w - legendW) / 2, ch / 2) - 2;
    const cx = r + 2;
    const cy = top + ch / 2;
    let a0 = -Math.PI / 2;
    data.forEach((d, i) => {
      const a1 = a0 + (Math.max(0, d.value) / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (a: number, rr: number) => `${cx + rr * Math.cos(a)} ${cy + rr * Math.sin(a)}`;
      const color = palette[i % palette.length];
      if (a1 - a0 >= Math.PI * 2 - 1e-6) parts.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}"/>`);
      else parts.push(`<path d="M ${cx} ${cy} L ${p(a0, r)} A ${r} ${r} 0 ${large} 1 ${p(a1, r)} Z" fill="${color}"/>`);
      a0 = a1;
    });
    data.slice(0, 6).forEach((d, i) => {
      const ly = top + 10 + i * 15;
      parts.push(
        `<rect x="${w - legendW}" y="${ly - 8}" width="9" height="9" fill="${palette[i % palette.length]}"/>`,
        `<text x="${w - legendW + 13}" y="${ly}" font-size="10" ${fontAttr}>${esc(fit(d.label, legendW - 50, 10))} ${esc(fmt(d.value))}${suffix}</text>`,
      );
    });
  } else if (spec.type === 'bar') {
    const max = Math.max(...data.map((d) => d.value), 0) || 1;
    const labelW = Math.min(150, w * 0.42);
    const bh = Math.min(22, ch / data.length);
    data.forEach((d, i) => {
      const y = top + i * bh;
      const bw = Math.max(1, ((w - labelW - 44) * Math.max(0, d.value)) / max);
      parts.push(
        `<text x="${labelW - 4}" y="${y + bh * 0.65}" text-anchor="end" font-size="10" ${fontAttr}>${esc(fit(d.label, labelW - 8, 10))}</text>`,
        `<rect x="${labelW}" y="${y + bh * 0.15}" width="${bw}" height="${bh * 0.7}" rx="2" fill="${palette[i % palette.length]}"/>`,
        `<text x="${labelW + bw + 4}" y="${y + bh * 0.65}" font-size="10" ${fontAttr}>${esc(fmt(d.value))}${suffix}</text>`,
      );
    });
  } else if (spec.type === 'line') {
    const vals = data.map((d) => d.value);
    const min = Math.min(...vals, 0);
    const max = Math.max(...vals) || 1;
    const pad = 14;
    const px = (i: number) => pad + (i * (w - 2 * pad)) / Math.max(1, data.length - 1);
    const py = (v: number) => top + 6 + (ch - 26) * (1 - (v - min) / (max - min || 1));
    parts.push(`<line x1="${pad}" y1="${top + ch - 20}" x2="${w - pad}" y2="${top + ch - 20}" stroke="${textColor}" stroke-opacity="0.3"/>`);
    parts.push(
      `<polyline points="${data.map((d, i) => `${px(i)},${py(d.value)}`).join(' ')}" fill="none" stroke="${palette[0]}" stroke-width="2.5"/>`,
    );
    data.forEach((d, i) => {
      parts.push(
        `<circle cx="${px(i)}" cy="${py(d.value)}" r="3" fill="${palette[0]}"/>`,
        `<text x="${px(i)}" y="${py(d.value) - 6}" text-anchor="middle" font-size="9" ${fontAttr}>${esc(fmt(d.value))}${suffix}</text>`,
        `<text x="${px(i)}" y="${top + ch - 6}" text-anchor="middle" font-size="9" ${fontAttr}>${esc(fit(d.label, (w - 28) / Math.max(1, data.length), 9))}</text>`,
      );
    });
  }
  return parts.join('');
}

export function elementSvg(el: InfographicElement): string {
  switch (el.type) {
    case 'rect':
      return `<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="${el.rx}" fill="${el.fill}"${el.stroke ? ` stroke="${el.stroke}"` : ''}/>`;
    case 'line':
      return `<line x1="${el.x}" y1="${el.y}" x2="${el.x2}" y2="${el.y2}" stroke="${el.stroke}" stroke-width="${el.width}" stroke-dasharray="6 5" stroke-linecap="round"/>`;
    case 'icon':
      return `<svg x="${el.x}" y="${el.y}" width="${el.size}" height="${el.size}" viewBox="0 0 64 64" color="${el.color}" style="color:${el.color}">${el.svg}</svg>`;
    case 'chart':
      return `<g transform="translate(${el.x} ${el.y})">${chartSvg(el.spec, el.w, el.h, el.palette, el.textColor, el.fontFamily)}</g>`;
    case 'text': {
      const lines = wrapText(el.text, el.w, el.fontSize);
      const x = el.anchor === 'middle' ? el.x + el.w / 2 : el.x;
      return `<text x="${x}" y="${el.y + el.fontSize}" font-size="${el.fontSize}" font-weight="${el.weight}" font-family="${esc(el.fontFamily)}" fill="${el.fill}" text-anchor="${el.anchor}">${lines
        .map((l, i) => `<tspan x="${x}" dy="${i === 0 ? 0 : el.fontSize * 1.25}">${esc(l)}</tspan>`)
        .join('')}</text>`;
    }
  }
}

export function infographicSvg(info: Infographic): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${info.width}" height="${info.height}" viewBox="0 0 ${info.width} ${info.height}">
<rect width="100%" height="100%" fill="${info.background}"/>
${info.elements.map(elementSvg).join('\n')}
</svg>`;
}
