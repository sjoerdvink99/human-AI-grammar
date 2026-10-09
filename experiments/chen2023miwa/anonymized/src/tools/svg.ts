// Shared SVG reading used by tool_1 (extract) and tool_4 / tool_5 (reading executed output).
import type { MarkRow } from '../types';

const NON_MARK = /axis|tick|legend|grid|domain|title|label|annotation|background/i;

export interface ParsedSvg {
  width: number;
  height: number;
  groups: { rect: MarkRow[]; circle: MarkRow[]; vertex: MarkRow[] };
}

function parseTranslate(t: string | null): [number, number] {
  if (!t) return [0, 0];
  let dx = 0, dy = 0;
  for (const m of t.matchAll(/translate\(\s*([-\d.eE]+)(?:[\s,]+([-\d.eE]+))?\s*\)/g)) {
    dx += Number(m[1]);
    dy += Number(m[2] ?? 0);
  }
  return [dx, dy];
}

function styleProp(el: Element, prop: string): string | null {
  const style = el.getAttribute('style');
  if (style) {
    const m = style.match(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`));
    if (m) return m[1].trim();
  }
  return el.getAttribute(prop);
}

function inherited(el: Element, prop: string): string | null {
  for (let e: Element | null = el; e; e = e.parentElement) {
    const v = styleProp(e, prop);
    if (v) return v;
  }
  return null;
}

/** Path vertices for M/L/H/V commands (absolute and relative). */
export function pathVertices(d: string): [number, number][] {
  const tokens = d.match(/[MLHVmlhvZz]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? [];
  const pts: [number, number][] = [];
  let cmd = 'M', x = 0, y = 0, i = 0;
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/[A-Za-z]/.test(tokens[i])) { cmd = tokens[i++]; if (/[Zz]/.test(cmd)) continue; }
    switch (cmd) {
      case 'M': case 'L': x = num(); y = num(); break;
      case 'm': case 'l': x += num(); y += num(); break;
      case 'H': x = num(); break;
      case 'h': x += num(); break;
      case 'V': y = num(); break;
      case 'v': y += num(); break;
      default: i++; continue;
    }
    pts.push([x, y]);
  }
  return pts;
}

export function parseSvg(svgText: string): ParsedSvg {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.getElementsByTagName('parsererror').length) {
    throw new Error('Not a valid SVG document.');
  }
  const vb = (root.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  const width = Number(root.getAttribute('width')) || vb[2] || 500;
  const height = Number(root.getAttribute('height')) || vb[3] || 300;
  const groups: ParsedSvg['groups'] = { rect: [], circle: [], vertex: [] };

  const walk = (el: Element, ox: number, oy: number, excluded: boolean) => {
    const [tx, ty] = parseTranslate(el.getAttribute('transform'));
    const X = ox + tx, Y = oy + ty;
    const cls = el.getAttribute('class') ?? '';
    const ex = excluded || NON_MARK.test(cls);
    const tag = el.nodeName.toLowerCase();
    const fill = inherited(el, 'fill') ?? '#000000';
    const num = (a: string) => Number(el.getAttribute(a) ?? 0);
    if (!ex && tag === 'rect') {
      const w = num('width'), h = num('height');
      const isBackground = w >= width * 0.9 && h >= height * 0.9;
      if (!isBackground) {
        const x = X + num('x'), y = Y + num('y');
        groups.rect.push({ id: groups.rect.length, tag: 'rect', x, y, width: w, height: h, cx: x + w / 2, cy: y + h / 2, r: 0, fill, datum: {} });
      }
    } else if (!ex && tag === 'circle') {
      const cx = X + num('cx'), cy = Y + num('cy'), r = num('r');
      groups.circle.push({ id: groups.circle.length, tag: 'circle', x: cx - r, y: cy - r, width: 2 * r, height: 2 * r, cx, cy, r, fill, datum: {} });
    } else if (!ex && tag === 'path') {
      const stroke = inherited(el, 'stroke');
      const color = fill === 'none' && stroke ? stroke : fill;
      for (const [px, py] of pathVertices(el.getAttribute('d') ?? '')) {
        groups.vertex.push({ id: groups.vertex.length, tag: 'vertex', x: X + px, y: Y + py, width: 0, height: 0, cx: X + px, cy: Y + py, r: 0, fill: color, datum: {} });
      }
    }
    for (const child of Array.from(el.children)) walk(child, X, Y, ex);
  };
  walk(root, 0, 0, false);
  return { width, height, groups };
}

/** Pick the mark group that best corresponds to `rowCount` data rows. */
export function pickMarks(parsed: ParsedSvg, rowCount?: number): MarkRow[] {
  const { rect, circle, vertex } = parsed.groups;
  const candidates = [circle, rect, vertex];
  if (rowCount !== undefined) {
    const exact = candidates.find((g) => g.length === rowCount);
    if (exact) return exact;
  }
  return candidates.reduce((a, b) => (b.length > a.length ? b : a));
}

export function readMarks(svgText: string, rowCount?: number): MarkRow[] {
  return pickMarks(parseSvg(svgText), rowCount);
}
