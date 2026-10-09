import type { View } from 'vega';
import type { AnimationPlan, BoundAnimation, Rect, Table } from '../../../shared/types.ts';
import type { SceneIndex } from './scenegraph.ts';

function norm(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 7);
  if (typeof v === 'number' && v > 3e11) return new Date(v).toISOString().slice(0, 7); // timestamp
  return String(v).trim().toLowerCase();
}
function matches(datumValue: unknown, target: string | number): boolean {
  const a = norm(datumValue), b = norm(target);
  if (a === b) return true;
  if (/^\d{4}(-\d{2})?/.test(a) && /^\d{4}(-\d{2})?/.test(b)) return a.startsWith(b) || b.startsWith(a);
  const na = Number(a), nb = Number(b);
  return Number.isFinite(na) && Number.isFinite(nb) && Math.abs(na - nb) < 1e-9;
}

function union(rects: Rect[]): Rect | null {
  if (!rects.length) return null;
  const x1 = Math.min(...rects.map((r) => r.x)), y1 = Math.min(...rects.map((r) => r.y));
  const x2 = Math.max(...rects.map((r) => r.x + r.w)), y2 = Math.max(...rects.map((r) => r.y + r.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

function encodingField(spec: Record<string, any>, ch: 'x' | 'y'): string | null {
  const units = Array.isArray(spec.layer) ? spec.layer : [spec];
  for (const u of [spec, ...units]) { const f = u?.encoding?.[ch]?.field; if (typeof f === 'string') return f; }
  return null;
}

/**
 * tool_5 match: scenegraph + animation_plans* -> bound_animations*.
 * Binds each plan's target (field + values) to scenegraph mark items by their data. When a line/area chart
 * has a single item per series, temporal targets are bound to points computed from the view's scales.
 */
export function bindAnimations(plans: AnimationPlan[], scene: SceneIndex, view: View, spec: Record<string, any>, data: Table): BoundAnimation[] {
  const all = [...scene.items.entries()];
  const xField = encodingField(spec, 'x'), yField = encodingField(spec, 'y');
  const [ox, oy] = (view as any).origin?.() ?? [0, 0];
  return plans.map((plan) => {
    const { field, values } = plan.target;
    let hits = all.filter(([, it]) => !values.length || (field in it.datum && values.some((v) => matches(it.datum[field], v))));
    if (!values.length) hits = all;
    let bounds = union(hits.map(([, it]) => it.bounds));
    // Point-in-line fallback: compute positions from scales for x-field targets.
    const lineLike = hits.length > 0 && hits.every(([, it]) => it.markType === 'line' || it.markType === 'area');
    // The x field may be computed by a transform (not in chart_data); then a date-like target field stands in for it.
    const xInData = !!xField && data.columns.includes(xField);
    const dateLike = values.length > 0 && values.every((v) => /^\d{4}(-\d{2})?/.test(String(v)));
    const xKey = xInData ? xField : dateLike ? field : null;
    if ((!hits.length || lineLike) && values.length && xKey && yField) {
      const pts: Rect[] = [];
      for (const v of values) {
        const rows = data.rows.filter((r) => field in r && matches(r[field], v));
        for (const r of rows.slice(0, 6)) {
          try {
            const xs = view.scale('x'), ys = view.scale('y');
            const raw = r[xKey];
            const discrete = ['band', 'point', 'ordinal'].includes((xs as any).type);
            const xv = discrete ? raw : typeof raw === 'string' && /^\d{4}-\d{2}$/.test(raw) ? new Date(`${raw}-01T00:00:00`) : typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw) ? new Date(raw) : raw;
            const px = xs(xv as any) + ox + (xs.bandwidth ? xs.bandwidth() / 2 : 0), py = ys(r[yField] as any) + oy;
            if (Number.isFinite(px) && Number.isFinite(py)) pts.push({ x: px - 5, y: py - 5, w: 10, h: 10 });
          } catch { /* scale missing */ }
        }
      }
      // Points inside a line/area: bind to computed positions; the line itself stays as context.
      if (pts.length) return { plan, itemIds: [], bounds: union(pts), points: pts };
    }
    return { plan, itemIds: hits.map(([id]) => id), bounds };
  });
}

const ease = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : 1 - Math.pow(1 - t, 3));

/** Clears effect styles from all mark elements. */
export function resetEffects(scene: SceneIndex, svg: SVGSVGElement | null) {
  for (const { el } of scene.items.values()) {
    if (!el) continue;
    el.style.opacity = ''; el.style.transform = ''; el.style.transformOrigin = ''; el.style.transformBox = '';
    el.style.strokeDasharray = ''; el.style.strokeDashoffset = ''; el.style.transition = '';
  }
  if (svg) { svg.style.transform = ''; svg.style.transformOrigin = ''; }
}

/** tool_5 execute (one frame): applies a bound animation's effect at local progress t (0..1). */
export function applyEffect(b: BoundAnimation, t: number, scene: SceneIndex, svg: SVGSVGElement | null) {
  resetEffects(scene, svg);
  const targets = new Set(b.itemIds);
  const e = ease(t / 0.45);
  const dimOthers = (level: number) => {
    for (const [id, it] of scene.items) if (it.el && !targets.has(id)) it.el.style.opacity = String(1 - (1 - level) * e);
  };
  const eachTarget = (fn: (el: SVGElement) => void) => b.itemIds.forEach((id) => { const el = scene.items.get(id)?.el; if (el) fn(el); });

  switch (b.plan.effect) {
    case 'fade-in':
      eachTarget((el) => (el.style.opacity = String(e)));
      break;
    case 'highlight':
      if (targets.size < scene.items.size) dimOthers(b.points?.length ? 0.4 : 0.15);
      break;
    case 'grow':
      eachTarget((el) => { el.style.transformBox = 'fill-box'; el.style.transformOrigin = 'bottom'; el.style.transform = `scaleY(${Math.max(0.001, e)})`; });
      break;
    case 'pulse':
      eachTarget((el) => { el.style.transformBox = 'fill-box'; el.style.transformOrigin = 'center'; el.style.transform = `scale(${1 + 0.18 * Math.abs(Math.sin(t * Math.PI * 3))})`; });
      if (targets.size < scene.items.size) dimOthers(0.4);
      break;
    case 'trace': {
      // Bound to points inside a line: trace the whole line(s) as context.
      const ids = b.itemIds.length ? b.itemIds : b.points?.length ? [...scene.items].filter(([, it]) => it.markType === 'line').map(([id]) => id) : [];
      ids.forEach((id) => { const el = scene.items.get(id)?.el; if (!el) return;
        if (el instanceof SVGGeometryElement && el.getAttribute('d')) {
          const L = el.getTotalLength();
          el.style.strokeDasharray = `${L}`; el.style.strokeDashoffset = `${L * (1 - ease(t / 0.8))}`;
        } else el.style.opacity = String(e);
      });
      break;
    }
    case 'zoom':
      if (svg && b.bounds) {
        const cx = b.bounds.x + b.bounds.w / 2, cy = b.bounds.y + b.bounds.h / 2;
        const k = Math.min(2.2, Math.max(1.2, 0.5 * Math.min(scene.size.w / Math.max(b.bounds.w, 20), scene.size.h / Math.max(b.bounds.h, 20))));
        svg.style.transformOrigin = `${cx}px ${cy}px`; svg.style.transform = `scale(${1 + (k - 1) * e})`;
      }
      break;
    case 'annotate':
      if (targets.size < scene.items.size) dimOthers(0.5);
      break;
  }
}
