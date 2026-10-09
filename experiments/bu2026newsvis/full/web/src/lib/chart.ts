// tool_3 in the browser: execute a Vega-Lite spec (render chart) and translate it into a scenegraph.
import * as vega from 'vega';
import * as vl from 'vega-lite';
import type { Bounds, ChartSettings, Table } from '../../../shared/types';

export function withData(spec: any, table: Table): any {
  const s = structuredClone(spec);
  s.$schema = 'https://vega.github.io/schema/vega-lite/v5.json';
  s.data = { values: structuredClone(table.rows) };
  return s;
}

export function defaultSettings(spec: any, heading: string): ChartSettings {
  const layers = spec.layer ?? [spec];
  const hasText = layers.some((l: any) => markType(l) === 'text');
  return { chartType: 'auto', color: '', title: typeof spec.title === 'string' ? spec.title : heading, showLabels: hasText };
}

function markType(l: any): string | undefined {
  return typeof l.mark === 'string' ? l.mark : l.mark?.type;
}

/** Applies chart_settings to a vega_spec deterministically (process 8, before [tool_3 execute]). */
export function applyChartSettings(spec: any, s: ChartSettings): any {
  const out = structuredClone(spec);
  if (!out.layer && out.mark) {
    out.layer = [{ mark: out.mark, encoding: out.encoding }];
    delete out.mark;
    delete out.encoding;
  }
  if (!out.layer) return out;
  out.title = s.title || undefined;
  const primary = out.layer.find((l: any) => markType(l) && markType(l) !== 'text') ?? out.layer[0];
  if (s.chartType !== 'auto') {
    const m = typeof primary.mark === 'string' ? { type: primary.mark } : { ...primary.mark };
    m.type = s.chartType;
    if (s.chartType !== 'bar') delete m.cornerRadiusEnd;
    if (s.chartType === 'line') m.point = true;
    primary.mark = m;
    // other non-text layers duplicate the primary mark (e.g. area under a line); keep them only for "auto"
    out.layer = out.layer.filter((l: any) => l === primary || markType(l) === 'text');
  }
  if (s.color) {
    primary.mark = typeof primary.mark === 'string' ? { type: primary.mark } : { ...primary.mark };
    primary.mark.color = s.color;
    if (primary.encoding) delete primary.encoding.color;
  }
  const hasText = out.layer.some((l: any) => markType(l) === 'text');
  if (s.showLabels && !hasText && primary.encoding?.x && primary.encoding?.y) {
    const y = primary.encoding.y;
    out.layer.push({
      mark: { type: 'text', dy: -8, fontWeight: 'bold' },
      encoding: { x: primary.encoding.x, y, text: { field: y.field, type: y.type ?? 'quantitative', format: ',.4~g' } },
    });
  } else if (!s.showLabels) {
    out.layer = out.layer.filter((l: any) => markType(l) !== 'text');
  }
  return out;
}

export interface SceneItem {
  id: string;
  markType: string;
  markName: string;
  bounds: Bounds;
  datum: Record<string, unknown>;
}
export interface RenderedChart {
  canvas: HTMLCanvasElement;
  svg: string;
  width: number;
  height: number;
  scale: number;
  scenegraph: SceneItem[]; // scenegraph (in canvas pixel coordinates)
}

/** [tool_3 execute] + [tool_3 translate]: render and extract absolute bounds of every data-mark item. */
export async function renderChart(spec: any, table: Table, scale = 2): Promise<RenderedChart> {
  const compiled = vl.compile(withData(spec, table)).spec;
  const view = new vega.View(vega.parse(compiled), { renderer: 'none' });
  await view.runAsync();
  const canvas = (await view.toCanvas(scale)) as unknown as HTMLCanvasElement;
  const svg = await view.toSVG();
  const [ox, oy] = view.origin();
  const items: SceneItem[] = [];
  let n = 0;
  const walkMark = (mark: any, dx: number, dy: number) => {
    for (const item of mark.items ?? []) {
      if (mark.marktype === 'group') {
        const gx = dx + (item.x ?? 0);
        const gy = dy + (item.y ?? 0);
        for (const child of item.items ?? []) walkMark(child, gx, gy);
        continue;
      }
      if (mark.role !== 'mark' || !item.datum) continue;
      let b = item.bounds;
      let x1: number, y1: number, x2: number, y2: number;
      if (b && Number.isFinite(b.x1) && b.x2 > b.x1 - 1 && mark.marktype !== 'line' && mark.marktype !== 'area') {
        ({ x1, y1, x2, y2 } = b);
      } else {
        x1 = (item.x ?? 0) - 6; x2 = (item.x ?? 0) + 6; y1 = (item.y ?? 0) - 6; y2 = (item.y ?? 0) + 6;
      }
      items.push({
        id: `m${n++}`,
        markType: mark.marktype,
        markName: mark.name ?? '',
        datum: item.datum,
        bounds: { x1: (ox + dx + x1) * scale, y1: (oy + dy + y1) * scale, x2: (ox + dx + x2) * scale, y2: (oy + dy + y2) * scale },
      });
    }
  };
  walkMark((view.scenegraph() as any).root, 0, 0);
  view.finalize();
  return { canvas, svg, width: canvas.width, height: canvas.height, scale, scenegraph: items };
}

/** Very small JSON syntax highlighter for showing vega_spec (formal medium). */
export function highlightJson(obj: unknown): string {
  const esc = JSON.stringify(obj, null, 2).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return esc.replace(/("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/gi, (m, s, colon, kw, num) => {
    if (s) return colon ? `<span class="j-key">${s}</span>${colon}` : `<span class="j-str">${s}</span>`;
    if (kw) return `<span class="j-kw">${m}</span>`;
    if (num) return `<span class="j-num">${m}</span>`;
    return m;
  });
}
