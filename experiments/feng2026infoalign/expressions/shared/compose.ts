import { fitFontSize, infographicSvg, textHeight } from './svg.ts';
import type { Blueprint, Infographic, InfographicElement } from './types.ts';
import type { LayoutContent } from './layout.ts';

// Process 6: [tool_3 compose] -> infographic, [tool_3 translate] -> svg_file.

export function mix(a: string, b: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return '#' + x.map((v, i) => Math.round(v * (1 - t) + y[i] * t).toString(16).padStart(2, '0')).join('');
}

export function composeInfographic(blueprint: Blueprint, c: LayoutContent): Infographic {
  const { style } = c;
  const els: InfographicElement[] = [];
  const later: InfographicElement[] = [];
  const unitIndex = (id: string) => Math.max(0, c.story_units.findIndex((u) => u.id === id));

  for (const r of blueprint.regions) {
    if (r.kind === 'connector') {
      els.push({ id: r.id, type: 'line', x: r.x, y: r.y, x2: r.x2 ?? r.x, y2: r.y2 ?? r.y, stroke: mix(style.textColor, style.background, 0.6), width: 2 });
    }
  }
  for (const r of blueprint.regions) {
    if (r.kind === 'title') {
      later.push({
        id: 'title',
        type: 'text',
        x: r.x,
        y: r.y,
        w: r.w,
        text: style.title,
        fontSize: 30,
        fontFamily: style.titleFont,
        fill: style.textColor,
        weight: 800,
        anchor: 'middle',
      });
    } else if (r.kind === 'piece') {
      const piece = c.story_pieces.find((p) => p.id === r.pieceId);
      if (!piece) continue;
      later.push({ id: `${r.id}-bg`, type: 'rect', x: r.x, y: r.y, w: r.w, h: r.h, rx: Math.min(r.h / 2, 17), fill: style.palette[0] });
      const fs = r.h > 60 ? 18 : 15;
      const th = textHeight(piece.title, r.w - 20, fs);
      later.push({
        id: `${r.id}-text`,
        type: 'text',
        x: r.x + 10,
        y: r.y + Math.max(4, (r.h - th) / 2 - 2),
        w: r.w - 20,
        text: piece.title,
        fontSize: fs,
        fontFamily: style.titleFont,
        fill: '#ffffff',
        weight: 700,
        anchor: 'middle',
      });
    } else if (r.kind === 'unit' && r.unitId) {
      const unit = c.story_units.find((u) => u.id === r.unitId);
      if (!unit) continue;
      const color = style.palette[unitIndex(unit.id) % style.palette.length];
      const icon = c.icons.find((i) => i.unitId === unit.id);
      const hl = c.highlights.find((h) => h.unitId === unit.id);
      const chart = c.charts.find((ch) => ch.unitId === unit.id);
      later.push({ id: `${r.id}-card`, type: 'rect', x: r.x, y: r.y, w: r.w, h: r.h, rx: style.cornerRadius, fill: mix(color, style.background, 0.86) });
      const tx = r.x + (icon ? 78 : 14);
      const tw = r.w - (icon ? 92 : 28);
      let ty = r.y + 14;
      if (icon) later.push({ id: `${r.id}-icon`, type: 'icon', x: r.x + 14, y: r.y + 14, size: 52, svg: icon.svg, color });
      if (hl) {
        const fs = fitFontSize(hl.text, tw, 24);
        later.push({ id: `${r.id}-hl`, type: 'text', x: tx, y: ty, w: tw, text: hl.text, fontSize: fs, fontFamily: style.titleFont, fill: mix(color, style.textColor, 0.25), weight: 800, anchor: 'start' });
        ty += textHeight(hl.text, tw, fs) + 4;
      }
      later.push({ id: `${r.id}-text`, type: 'text', x: tx, y: ty, w: tw, text: unit.text, fontSize: 13, fontFamily: style.fontFamily, fill: style.textColor, weight: 400, anchor: 'start' });
      ty += textHeight(unit.text, tw, 13) + 10;
      if (icon) ty = Math.max(ty, r.y + 80);
      if (chart) {
        const ch = r.y + r.h - 10 - ty;
        if (ch > 40)
          later.push({ id: `${r.id}-chart`, type: 'chart', x: r.x + 14, y: ty, w: r.w - 28, h: ch, spec: chart, palette: style.palette, textColor: style.textColor, fontFamily: style.fontFamily });
      }
    }
  }
  return { width: blueprint.width, height: blueprint.height, background: style.background, elements: [...els, ...later] };
}

/** [tool_3 translate] infographic -> svg_file */
export function exportSvg(info: Infographic): string {
  return infographicSvg(info);
}
