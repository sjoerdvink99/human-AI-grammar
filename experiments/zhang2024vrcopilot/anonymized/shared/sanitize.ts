// Validation of generative outputs. Everything a model returns passes through here before it
// reaches state, so constraints (fixed label sets, coordinate bounds, safe colors/paths) are
// enforced in code, not only in prompts.
import {
  LABELS, SCENE_H, SCENE_W, STYLES,
  type Label, type LayoutRecord, type LayoutRequest, type ObjectRecord, type ObjectRequest,
  type Rect, type RegionRequest, type SceneObjectRecord, type SceneRequest, type Shape, type Style,
} from './types.ts';

const num = (v: unknown, lo: number, hi: number, dflt: number): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
  if (!Number.isFinite(n)) return dflt;
  return Math.min(hi, Math.max(lo, n));
};
const str = (v: unknown, max = 200, dflt = ''): string =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : dflt;

const NAMED = new Set([
  'none', 'black', 'white', 'red', 'green', 'blue', 'yellow', 'orange', 'purple', 'pink', 'brown', 'gray', 'grey',
  'cyan', 'magenta', 'gold', 'silver', 'navy', 'teal', 'olive', 'maroon', 'lime', 'skyblue', 'tan', 'beige',
  'darkgreen', 'darkblue', 'lightblue', 'lightgreen', 'darkgray', 'lightgray', 'transparent',
]);
export function color(v: unknown, dflt = '#888888'): string {
  const s = str(v, 40).toLowerCase();
  if (/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(s)) return s;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/.test(s)) return s;
  if (NAMED.has(s)) return s;
  return dflt;
}

/** Path data restricted to SVG path commands and numbers. */
export function pathData(v: unknown): string | null {
  const s = str(v, 4000);
  if (!s || !/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]+$/.test(s) || !/^\s*[Mm]/.test(s)) return null;
  return s;
}

const L = -50, H = 150; // allow slight overflow of the 100×100 local box

export function shape(raw: unknown): Shape | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const common = {
    fill: color(r.fill, r.type === 'line' ? 'none' : '#888888'),
    ...(r.stroke !== undefined ? { stroke: color(r.stroke, 'none') } : {}),
    ...(r.strokeWidth !== undefined ? { strokeWidth: num(r.strokeWidth, 0, 20, 1) } : {}),
    ...(r.opacity !== undefined ? { opacity: num(r.opacity, 0, 1, 1) } : {}),
  };
  switch (r.type) {
    case 'rect':
      return { type: 'rect', x: num(r.x, L, H, 0), y: num(r.y, L, H, 0), w: num(r.w ?? r.width, 0, 200, 10), h: num(r.h ?? r.height, 0, 200, 10), ...(r.rx !== undefined ? { rx: num(r.rx, 0, 100, 0) } : {}), ...common };
    case 'circle':
      return { type: 'circle', cx: num(r.cx, L, H, 50), cy: num(r.cy, L, H, 50), r: num(r.r, 0, 150, 10), ...common };
    case 'ellipse':
      return { type: 'ellipse', cx: num(r.cx, L, H, 50), cy: num(r.cy, L, H, 50), rx: num(r.rx, 0, 150, 10), ry: num(r.ry, 0, 150, 10), ...common };
    case 'polygon': {
      const pts = Array.isArray(r.points) ? r.points.map((p) => num(p, L, H, 0)) : [];
      if (pts.length < 6 || pts.length % 2) return null;
      return { type: 'polygon', points: pts.slice(0, 400), ...common };
    }
    case 'path': {
      const d = pathData(r.d);
      return d ? { type: 'path', d, ...common } : null;
    }
    case 'line':
      return { type: 'line', x1: num(r.x1, L, H, 0), y1: num(r.y1, L, H, 0), x2: num(r.x2, L, H, 100), y2: num(r.y2, L, H, 100), ...common, stroke: color(r.stroke, '#333333') };
    default:
      return null;
  }
}

export function shapes(raw: unknown): Shape[] {
  return (Array.isArray(raw) ? raw : []).slice(0, 80).map(shape).filter((s): s is Shape => s !== null);
}

export function objectRecord(raw: unknown): ObjectRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const s = shapes(r.shapes);
  if (s.length === 0) return null;
  return { name: str(r.name, 60, 'object') || 'object', category: str(r.category, 40, 'object') || 'object', shapes: s };
}

export function sceneRect(raw: Record<string, unknown>): Rect {
  const w = num(raw.w ?? raw.width, 5, SCENE_W, 100);
  const h = num(raw.h ?? raw.height, 5, SCENE_H, 100);
  return { x: num(raw.x, -w / 2, SCENE_W - w / 2, 0), y: num(raw.y, -h / 2, SCENE_H - h / 2, 0), w, h };
}

export function sceneObjectRecord(raw: unknown): SceneObjectRecord | null {
  const o = objectRecord(raw);
  if (!o) return null;
  const r = raw as Record<string, unknown>;
  return { ...o, ...sceneRect(r), ...(typeof r.regionId === 'string' ? { regionId: str(r.regionId, 64) } : {}) };
}

export function label(v: unknown): Label {
  const s = str(v, 40).toLowerCase();
  return (LABELS as readonly string[]).includes(s) ? (s as Label) : 'object';
}

export function style(v: unknown): Style {
  return (STYLES as readonly string[]).includes(v as string) ? (v as Style) : 'flat';
}

export function layoutRecord(raw: unknown): LayoutRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  return { ...sceneRect(r), label: label(r.label), description: str(r.description, 200) };
}

const strList = (v: unknown, n = 20): string[] =>
  (Array.isArray(v) ? v : []).map((x) => str(x, 80)).filter(Boolean).slice(0, n);

export const requests = {
  object(raw: unknown): ObjectRequest {
    const r = (raw ?? {}) as Record<string, unknown>;
    return { subject: str(r.subject, 80) || 'object', attributes: strList(r.attributes, 10), style: str(r.style, 40) || 'flat', count: Math.round(num(r.count, 1, 6, 4)) };
  },
  scene(raw: unknown): SceneRequest {
    const r = (raw ?? {}) as Record<string, unknown>;
    return { theme: str(r.theme, 120) || 'scene', elements: strList(r.elements, 20), style: str(r.style, 40) || 'flat' };
  },
  layout(raw: unknown): LayoutRequest {
    const r = (raw ?? {}) as Record<string, unknown>;
    return { theme: str(r.theme, 120) || 'scene', elements: strList(r.elements, 20) };
  },
  region(raw: unknown): RegionRequest {
    const r = (raw ?? {}) as Record<string, unknown>;
    return { label: label(r.label), description: str(r.description, 200) };
  },
};
