// tool_5: scenegraph binding ([tool_5 match]) and animation execution ([tool_5 execute]).
import type { AnimationPlan, Bounds, NarrationSegment } from '../../../shared/types';
import type { RenderedChart, SceneItem } from './chart';
import { measureAnnotation, type AnnotationBox } from './layout';

export const STAGE = { w: 1280, h: 720 };
const CHART_AREA = { x: 70, y: 120, w: 1140, h: 520 };

/** bound_animations: animation plans attached to concrete chart elements (stage coordinates) */
export interface BoundAnimation {
  plan: AnimationPlan;
  itemIds: string[];
  targets: Bounds[];
  union: Bounds;
  bound: boolean; // false when no element matched and the whole chart is targeted
}

export interface ChartStage {
  chart: RenderedChart;
  rect: { x: number; y: number; w: number; h: number };
  scale: number;
}

export function placeChart(chart: RenderedChart): ChartStage {
  const s = Math.min(CHART_AREA.w / chart.width, CHART_AREA.h / chart.height);
  const w = chart.width * s, h = chart.height * s;
  return { chart, scale: s, rect: { x: CHART_AREA.x + (CHART_AREA.w - w) / 2, y: CHART_AREA.y + (CHART_AREA.h - h) / 2, w, h } };
}

export function toStage(st: ChartStage, b: Bounds): Bounds {
  return { x1: st.rect.x + b.x1 * st.scale, y1: st.rect.y + b.y1 * st.scale, x2: st.rect.x + b.x2 * st.scale, y2: st.rect.y + b.y2 * st.scale };
}

function union(bs: Bounds[]): Bounds {
  return bs.reduce((a, b) => ({ x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1), x2: Math.max(a.x2, b.x2), y2: Math.max(a.y2, b.y2) }));
}

/** [tool_5 match]: bind each plan's target (field + values) to scenegraph items whose datum matches. */
export function bindAnimations(plans: AnimationPlan[], st: ChartStage): BoundAnimation[] {
  const items = st.chart.scenegraph;
  const allBounds = items.map((i) => toStage(st, i.bounds));
  const whole = allBounds.length ? union(allBounds) : { x1: st.rect.x, y1: st.rect.y, x2: st.rect.x + st.rect.w, y2: st.rect.y + st.rect.h };
  return plans.map((plan) => {
    const want = new Set(plan.target.values.map(String));
    const hits: SceneItem[] = want.size
      ? items.filter((i) => want.has(String(i.datum[plan.target.field])) && i.markType !== 'text')
      : [];
    const targets = hits.map((h) => toStage(st, h.bounds));
    return targets.length
      ? { plan, itemIds: hits.map((h) => h.id), targets, union: union(targets), bound: true }
      : { plan, itemIds: [], targets: [whole], union: whole, bound: want.size === 0 };
  });
}

/** Timeline of a visualization clip: each animation runs while its narration segment is spoken. */
export interface TimelineEntry { start: number; duration: number; segment?: NarrationSegment }
export const INTRO = 0.8;
const GAP = 0.35;
export function buildTimeline(bound: BoundAnimation[], segments: NarrationSegment[]): { entries: TimelineEntry[]; total: number } {
  let t = INTRO;
  const entries = bound.map((b) => {
    const seg = segments.find((s) => s.planId === b.plan.id);
    const duration = Math.max(1.6, seg?.duration ?? b.plan.narration.split(/\s+/).length * 0.4);
    const e = { start: t, duration, segment: seg };
    t += duration + GAP;
    return e;
  });
  return { entries, total: t + 0.8 };
}

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - (1 - x) ** 3);

function defaultBox(ctx: CanvasRenderingContext2D, b: BoundAnimation): AnnotationBox {
  const m = measureAnnotation(ctx, b.plan.annotation);
  const x = Math.min(STAGE.w - m.w - 10, Math.max(10, (b.union.x1 + b.union.x2) / 2 - m.w / 2));
  const y = Math.max(100, b.union.y1 - m.h - 16);
  return { planId: b.plan.id, x, y, w: m.w, h: m.h, cost: 0 };
}

function drawAnnotation(ctx: CanvasRenderingContext2D, text: string, box: AnnotationBox, reveal: number, alpha: number, accent: string) {
  const m = measureAnnotation(ctx, text);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.w, box.h, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#111827';
  ctx.font = '600 22px Inter, Helvetica, sans-serif';
  const total = text.split(/\s+/).length;
  let shown = Math.ceil(reveal * total);
  m.lines.forEach((line, i) => {
    const ws = line.split(' ');
    const vis = ws.slice(0, Math.max(0, shown)).join(' ');
    shown -= ws.length;
    ctx.fillText(vis, box.x + 14, box.y + 34 + i * 28);
  });
  ctx.restore();
}

function drawSubtitle(ctx: CanvasRenderingContext2D, seg: NarrationSegment | undefined, text: string, lt: number) {
  const words = seg?.words ?? text.split(/\s+/).map((w) => ({ word: w, start: 0, end: 0 }));
  ctx.save();
  ctx.font = '500 22px Inter, Helvetica, sans-serif';
  const lineW = 1000;
  const lines: (typeof words)[] = [[]];
  let cur = 0;
  for (const w of words) {
    const ww = ctx.measureText(w.word + ' ').width;
    if (cur + ww > lineW && lines[lines.length - 1].length) lines.push([]), (cur = 0);
    lines[lines.length - 1].push(w);
    cur += ww;
  }
  const y0 = STAGE.h - 22 - (lines.length - 1) * 28;
  ctx.fillStyle = 'rgba(17,24,39,0.82)';
  ctx.fillRect(0, y0 - 30, STAGE.w, STAGE.h - y0 + 30);
  lines.forEach((ln, li) => {
    const width = ln.reduce((s, w) => s + ctx.measureText(w.word + ' ').width, 0);
    let x = (STAGE.w - width) / 2;
    for (const w of ln) {
      ctx.fillStyle = lt >= w.start && lt < w.end ? '#fbbf24' : lt >= w.end ? '#ffffff' : '#9ca3af';
      ctx.fillText(w.word, x, y0 + li * 28);
      x += ctx.measureText(w.word + ' ').width;
    }
  });
  ctx.restore();
}

/** [tool_5 execute]: draws one frame of the animated chart at time t (seconds). */
export function drawChartFrame(
  ctx: CanvasRenderingContext2D,
  st: ChartStage,
  heading: string,
  bound: BoundAnimation[],
  timeline: TimelineEntry[],
  boxes: AnnotationBox[] | undefined,
  t: number,
  accent = '#f59e0b',
) {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, STAGE.w, STAGE.h);
  ctx.fillStyle = '#111827';
  ctx.font = '700 36px Inter, Helvetica, sans-serif';
  ctx.fillText(heading, 70, 72);

  const active = timeline.findIndex((e) => t >= e.start && t < e.start + e.duration);
  const lastIdx = timeline.reduce((acc, e, i) => (t >= e.start ? i : acc), -1);
  const b = active >= 0 ? bound[active] : null;
  const lt = active >= 0 ? t - timeline[active].start : 0;
  const p = ease(lt / 0.8);

  // camera (zoom effect)
  ctx.save();
  if (b?.plan.effect === 'zoom') {
    const cx = (b.union.x1 + b.union.x2) / 2, cy = (b.union.y1 + b.union.y2) / 2;
    const out = ease((timeline[active].duration - lt) / 0.6);
    const z = 1 + 0.4 * Math.min(p, out);
    ctx.translate(cx, cy);
    ctx.scale(z, z);
    ctx.translate(-cx, -cy);
  }
  ctx.globalAlpha = ease(t / INTRO);
  ctx.drawImage(st.chart.canvas, st.rect.x, st.rect.y, st.rect.w, st.rect.h);
  ctx.globalAlpha = 1;

  if (b) {
    const eff = b.plan.effect;
    if (eff === 'highlight') {
      ctx.save();
      ctx.beginPath();
      ctx.rect(st.rect.x, st.rect.y, st.rect.w, st.rect.h);
      for (const r of b.targets) ctx.rect(r.x2 + 3, r.y1 - 3, -(r.x2 - r.x1 + 6), r.y2 - r.y1 + 6);
      ctx.fillStyle = `rgba(255,255,255,${0.65 * p})`;
      ctx.fill('evenodd');
      ctx.restore();
    }
    if (eff === 'fade-in' || eff === 'grow') {
      for (const r of b.targets) {
        ctx.fillStyle = '#ffffff';
        if (eff === 'fade-in') {
          ctx.globalAlpha = 1 - p;
          ctx.fillRect(r.x1 - 2, r.y1 - 2, r.x2 - r.x1 + 4, r.y2 - r.y1 + 4);
          ctx.globalAlpha = 1;
        } else {
          const g = ease(lt / 1.2);
          ctx.fillRect(r.x1 - 2, r.y1 - 2, r.x2 - r.x1 + 4, (r.y2 - r.y1) * (1 - g) + 2);
        }
      }
    }
    if (eff === 'pulse' || eff === 'highlight') {
      const pulse = eff === 'pulse' ? 3 + 3 * Math.abs(Math.sin(lt * 5)) : 2.5;
      ctx.strokeStyle = accent;
      ctx.lineWidth = pulse;
      for (const r of b.targets) ctx.strokeRect(r.x1 - 4, r.y1 - 4, r.x2 - r.x1 + 8, r.y2 - r.y1 + 8);
    }
    if (eff === 'underline') {
      ctx.strokeStyle = accent;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      const u = b.union;
      ctx.beginPath();
      ctx.moveTo(u.x1, u.y2 + 10);
      ctx.lineTo(u.x1 + (u.x2 - u.x1) * p, u.y2 + 10);
      ctx.stroke();
    }
  }
  ctx.restore(); // camera

  // annotations: earlier ones faded, current one revealed in sync with narration
  for (let i = 0; i <= lastIdx; i++) {
    const bi = bound[i];
    const box = boxes?.find((x) => x.planId === bi.plan.id) ?? defaultBox(ctx, bi);
    const isActive = i === active;
    if (!isActive && i !== lastIdx) continue;
    const seg = timeline[i];
    const reveal = isActive ? Math.min(1, (t - seg.start) / Math.max(0.5, seg.duration * 0.7)) : 1;
    drawAnnotation(ctx, bi.plan.annotation, box, reveal, isActive ? 1 : 0.45, accent);
    if (isActive && bi.plan.effect === 'arrow') {
      const fx = box.x + box.w / 2, fy = box.y + box.h / 2;
      const tx = (bi.union.x1 + bi.union.x2) / 2, ty = (bi.union.y1 + bi.union.y2) / 2;
      const ex = fx + (tx - fx) * p, ey = fy + (ty - fy) * p;
      ctx.strokeStyle = accent;
      ctx.fillStyle = accent;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(fx, box.y + (ty > fy ? box.h : 0));
      ctx.lineTo(ex, ey);
      ctx.stroke();
      const a = Math.atan2(ey - fy, ex - fx);
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - 16 * Math.cos(a - 0.4), ey - 16 * Math.sin(a - 0.4));
      ctx.lineTo(ex - 16 * Math.cos(a + 0.4), ey - 16 * Math.sin(a + 0.4));
      ctx.fill();
    }
  }
  if (active >= 0) drawSubtitle(ctx, timeline[active].segment, bound[active].plan.narration, lt);
  ctx.restore();
}

export { drawSubtitle };
