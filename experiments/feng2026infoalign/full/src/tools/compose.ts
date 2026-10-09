// tool_3 [compose]: arranges story content and visual elements according to the selected blueprint
// → infographic_1 (an editable list of canvas elements).
import type {
  Blueprint,
  CanvasElement,
  ChartSpec,
  Highlight,
  Icon,
  Infographic,
  StoryPiece,
  StoryUnit,
  Style,
} from '../../shared/types.ts';
import { TYPO } from './layoutOptimizer.ts';

export interface ComposeInput {
  blueprint: Blueprint;
  title: string;
  pieces: StoryPiece[];
  units: StoryUnit[];
  highlights: Highlight[];
  charts: ChartSpec[];
  icons: Icon[];
  style: Style;
}

/** Mix two hex colors; t=0 → a, t=1 → b. */
export function mix(a: string, b: string, t: number) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

let counter = 0;
export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export function composeInfographic(inp: ComposeInput): Infographic {
  const { blueprint: bp, style } = inp;
  const pal = style.palette;
  const cardFill = mix(pal.background, pal.primary, 0.07);
  const els: CanvasElement[] = [];
  for (const e of bp.elements) {
    const id = `${e.kind}:${e.ref || 'main'}`;
    switch (e.kind) {
      case 'title':
        els.push({ id, type: 'text', x: e.x, y: e.y, w: e.w, h: e.h, text: inp.title, fontFamily: style.titleFont, fontSize: TYPO.title, fontWeight: 800, fill: pal.primary });
        break;
      case 'piece':
        els.push({ id, type: 'rect', x: e.x, y: e.y, w: e.w, h: e.h, fill: cardFill, stroke: mix(cardFill, pal.primary, 0.15), radius: 14 });
        break;
      case 'pieceTitle': {
        const p = inp.pieces.find((p) => p.id === e.ref);
        els.push({ id, type: 'text', x: e.x, y: e.y, w: e.w, h: e.h, text: p?.title ?? '', fontFamily: style.titleFont, fontSize: TYPO.pieceTitle, fontWeight: 700, fill: pal.text });
        break;
      }
      case 'unit': {
        const u = inp.units.find((u) => u.id === e.ref);
        els.push({
          id, type: 'text', x: e.x, y: e.y, w: e.w, h: e.h, text: u?.text ?? '',
          highlights: inp.highlights.filter((h) => h.unitId === e.ref).map((h) => h.phrase),
          fontFamily: style.bodyFont, fontSize: TYPO.unit, fontWeight: 400, fill: pal.text, highlightColor: pal.accent,
        });
        break;
      }
      case 'icon': {
        const icon = inp.icons.find((i) => i.pieceId === e.ref);
        if (icon) els.push({ id, type: 'icon', x: e.x, y: e.y, w: e.w, h: e.h, svg: icon.svg });
        break;
      }
      case 'chart': {
        const chart = inp.charts.find((c) => c.unitId === e.ref);
        if (chart) els.push({ id, type: 'chart', x: e.x, y: e.y, w: e.w, h: e.h, chart, fontFamily: style.bodyFont });
        break;
      }
      case 'connector':
        if (e.ref.startsWith('dot:')) {
          els.push({ id, type: 'rect', x: e.x - 8, y: e.y - 8, w: 16, h: 16, radius: 8, fill: pal.accent, stroke: pal.background, strokeWidth: 3 });
        } else {
          els.push({
            id, type: 'line', x: e.x, y: e.y, w: 0, h: 0, x2: e.x2, y2: e.y2,
            stroke: e.ref === 'divider' ? pal.muted : pal.secondary,
            strokeWidth: e.ref === 'axis' ? 3 : 2,
            arrow: e.ref.startsWith('arrow:'),
            dashed: e.ref === 'divider' || e.ref.startsWith('spoke:'),
          });
        }
        break;
      case 'subtitle':
        break;
    }
  }
  return { width: bp.width, height: bp.height, background: pal.background, palette: pal, elements: els };
}
