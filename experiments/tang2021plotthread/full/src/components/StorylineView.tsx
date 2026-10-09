import { useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { EditGesture, GestureMode, Layout, Point, Region, StoryScript, StyleLayer } from '../shared/types.ts';
import { COL, SEG, xOf, orderAt } from '../shared/optimizer.ts';
import { normRegion } from '../shared/sketch.ts';

export type Tool =
  | GestureMode
  | 'region'
  | 'sketch'
  | 'line-style'
  | 'relationship'
  | 'icon'
  | 'text'
  | 'image'
  | 'move'
  | 'none';

export const PALETTE = ['#e4572e', '#2e86ab', '#76b041', '#f3a712', '#8e44ad', '#17bebb', '#d1495b', '#3d405b', '#a26769', '#00798c', '#edae49', '#66a182'];

export function charColor(script: StoryScript, id: string, style?: StyleLayer): string {
  const s = style?.lineStyles[id]?.color;
  if (s) return s;
  const i = script.characters.findIndex((c) => c.id === id);
  return PALETTE[(i < 0 ? 0 : i) % PALETTE.length];
}

/** Smooth storyline path segments for one character (one string per continuous run). */
export function linePaths(y: (number | null)[]): string[] {
  const runs: string[] = [];
  let d = '';
  for (let t = 0; t < y.length; t++) {
    const v = y[t];
    if (v == null) {
      if (d) runs.push(d);
      d = '';
      continue;
    }
    const xl = xOf(t) - SEG / 2;
    const xr = xOf(t) + SEG / 2;
    if (!d) d = `M${xl},${v} L${xr},${v}`;
    else {
      const pv = y[t - 1]!;
      const px = xOf(t - 1) + SEG / 2;
      const mx = (px + xl) / 2;
      d += ` C${mx},${pv} ${mx},${v} ${xl},${v} L${xr},${v}`;
    }
  }
  if (d) runs.push(d);
  return runs;
}

/** y of a line at an arbitrary x (follows the drawn curve approximately). */
function yAtX(y: (number | null)[], x: number): number | null {
  const t = Math.floor(x / COL);
  const a = y[t];
  const b = y[t + 1];
  if (a == null) return b ?? null;
  if (b == null) return a;
  const xr = xOf(t) + SEG / 2;
  const xl = xOf(t + 1) - SEG / 2;
  if (x <= xr) return a;
  if (x >= xl) return b;
  const f = (x - xr) / (xl - xr);
  const s = f * f * (3 - 2 * f);
  return a + (b - a) * s;
}

export function layoutBounds(layout: Layout) {
  let min = 0;
  let max = 0;
  for (const ys of Object.values(layout.y))
    for (const v of ys)
      if (v != null) {
        min = Math.min(min, v);
        max = Math.max(max, v);
      }
  return { x: -130, y: min - 70, w: xOf(Math.max(0, layout.T - 1)) + 220, h: max - min + 140 };
}

interface Props {
  layout: Layout;
  script: StoryScript;
  style?: StyleLayer;
  tool?: Tool;
  interactive?: boolean;
  compact?: boolean;
  region?: Region | null;
  path?: Point[] | null;
  highlight?: string[];
  selectedCharacter?: string | null;
  selectedMark?: string | null;
  onGesture?: (g: EditGesture) => void;
  onRegion?: (r: Region) => void;
  onPath?: (p: Point[]) => void;
  onLineClick?: (c: string, t: number) => void;
  onCanvasClick?: (p: Point) => void;
  onMarkMove?: (id: string, p: Point) => void;
  onMarkSelect?: (id: string | null) => void;
  svgRef?: React.RefObject<SVGSVGElement | null>;
}

type Drag =
  | { kind: 'gesture'; mode: GestureMode; character: string; t: number; fromY: number; cur: Point }
  | { kind: 'region'; start: Point; cur: Point }
  | { kind: 'sketch'; pts: Point[] }
  | { kind: 'mark'; id: string; offset: Point };

export function StorylineView(props: Props) {
  const { layout, script, style, tool = 'none', interactive = false, compact = false } = props;
  const localRef = useRef<SVGSVGElement | null>(null);
  const ref = props.svgRef ?? localRef;
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const b = layoutBounds(layout);
  const names = new Map(script.characters.map((c) => [c.id, c.name]));
  const sceneById = new Map(script.scenes.map((s) => [s.id, s]));

  const toLayout = (e: { clientX: number; clientY: number }): Point => {
    const svg = ref.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };
  const tAt = (x: number) => Math.max(0, Math.min(layout.T - 1, Math.round(x / COL)));
  const nearestLine = (p: Point): string | null => {
    let best: string | null = null;
    let bd = 10;
    for (const c of Object.keys(layout.y)) {
      const v = yAtX(layout.y[c], p.x);
      if (v == null) continue;
      const d = Math.abs(v - p.y);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  };

  const onDown = (e: RPointerEvent<SVGSVGElement>) => {
    if (!interactive) return;
    const p = toLayout(e);
    const t = tAt(p.x);
    const target = e.target as Element;
    const markId = target.closest('[data-mark]')?.getAttribute('data-mark');
    if (tool === 'move') {
      if (markId) {
        const mk = [...(style?.icons ?? []), ...(style?.texts ?? []), ...(style?.images ?? [])].find((m) => m.id === markId);
        if (mk) {
          props.onMarkSelect?.(markId);
          setDrag({ kind: 'mark', id: markId, offset: { x: p.x - mk.x, y: p.y - mk.y } });
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
        }
      } else props.onMarkSelect?.(null);
      return;
    }
    if (tool === 'reorder' || tool === 'bend' || tool === 'straighten') {
      const c = nearestLine(p);
      if (!c || layout.y[c][t] == null) return;
      setDrag({ kind: 'gesture', mode: tool, character: c, t, fromY: layout.y[c][t]!, cur: p });
    } else if (tool === 'space') {
      // the line directly above the pressed point at this time step
      const above = orderAt(layout, t).filter((c) => layout.y[c][t]! < p.y);
      if (!above.length) return;
      setDrag({ kind: 'gesture', mode: 'space', character: above[above.length - 1], t, fromY: p.y, cur: p });
    } else if (tool === 'region') setDrag({ kind: 'region', start: p, cur: p });
    else if (tool === 'sketch') setDrag({ kind: 'sketch', pts: [p] });
    else if (tool === 'line-style' || tool === 'relationship') {
      const c = nearestLine(p);
      if (c) props.onLineClick?.(c, t);
      return;
    } else if (tool === 'icon' || tool === 'text' || tool === 'image') {
      props.onCanvasClick?.(p);
      return;
    } else return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };

  const onMove = (e: RPointerEvent<SVGSVGElement>) => {
    if (!interactive) return;
    const p = toLayout(e);
    if (!drag) {
      if (['reorder', 'bend', 'straighten', 'line-style', 'relationship'].includes(tool)) setHover(nearestLine(p));
      return;
    }
    if (drag.kind === 'gesture' || drag.kind === 'region') setDrag({ ...drag, cur: p });
    else if (drag.kind === 'sketch') setDrag({ kind: 'sketch', pts: [...drag.pts, p] });
    else if (drag.kind === 'mark') props.onMarkMove?.(drag.id, { x: p.x - drag.offset.x, y: p.y - drag.offset.y });
  };

  const onUp = (e: RPointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    const p = toLayout(e);
    if (drag.kind === 'gesture') {
      props.onGesture?.({ mode: drag.mode, character: drag.character, t: drag.t, toT: tAt(p.x), fromY: drag.fromY, toY: p.y });
    } else if (drag.kind === 'region') {
      const r = normRegion({ x0: drag.start.x, y0: drag.start.y, x1: p.x, y1: p.y });
      if (r.x1 - r.x0 > 5 && r.y1 - r.y0 > 5) props.onRegion?.(r);
    } else if (drag.kind === 'sketch') {
      if (drag.pts.length > 2) props.onPath?.(drag.pts);
    }
    setDrag(null);
  };

  const highlight = new Set(props.highlight ?? []);
  const dim = highlight.size > 0;
  const showBoxes = style?.showSceneBoxes ?? true;

  const relPaths = (style?.relationships ?? []).map((r) => {
    const ya = layout.y[r.a];
    const yb = layout.y[r.b];
    if (!ya || !yb) return null;
    const x0 = xOf(r.t0) - SEG / 2;
    const x1 = xOf(r.t1) + SEG / 2;
    const n = Math.max(8, Math.round((x1 - x0) / 4));
    if (r.kind === 'band') {
      const top: string[] = [];
      const bot: string[] = [];
      for (let i = 0; i <= n; i++) {
        const x = x0 + ((x1 - x0) * i) / n;
        const a = yAtX(ya, x);
        const bb = yAtX(yb, x);
        if (a == null || bb == null) continue;
        top.push(`${x},${a}`);
        bot.unshift(`${x},${bb}`);
      }
      return <polygon key={r.id} points={[...top, ...bot].join(' ')} fill={r.color} opacity={0.25} />;
    }
    // twine: two strands weaving between the lines
    const s1: string[] = [];
    const s2: string[] = [];
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n;
      const a = yAtX(ya, x);
      const bb = yAtX(yb, x);
      if (a == null || bb == null) continue;
      const mid = (a + bb) / 2;
      const amp = Math.max(4, Math.abs(bb - a) / 2);
      const ph = Math.sin(((x - x0) / 30) * Math.PI);
      s1.push(`${x},${mid + amp * ph}`);
      s2.push(`${x},${mid - amp * ph}`);
    }
    return (
      <g key={r.id} opacity={0.9}>
        <polyline points={s1.join(' ')} fill="none" stroke={charColor(script, r.a, style)} strokeWidth={2.5} />
        <polyline points={s2.join(' ')} fill="none" stroke={charColor(script, r.b, style)} strokeWidth={2.5} />
      </g>
    );
  });
  const twined = new Set(
    (style?.relationships ?? []).filter((r) => r.kind === 'twine').flatMap((r) => [r.a, r.b]),
  );

  return (
    <svg
      ref={ref}
      className={`storyline ${interactive ? `tool-${tool}` : ''}`}
      viewBox={`${b.x} ${b.y} ${b.w} ${b.h}`}
      preserveAspectRatio="xMidYMid meet"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerLeave={() => setHover(null)}
      style={{ background: style?.background ?? '#fffdf8' }}
    >
      {!compact &&
        Array.from({ length: layout.T }, (_, t) => (
          <g key={`t${t}`}>
            <line x1={xOf(t)} x2={xOf(t)} y1={b.y + 20} y2={b.y + b.h - 10} stroke="#000" opacity={0.04} />
            <text x={xOf(t)} y={b.y + 16} textAnchor="middle" fontSize={10} fill="#999">
              t{t}
            </text>
          </g>
        ))}
      {showBoxes &&
        layout.groups.map((gs, t) =>
          gs.map((g, gi) => {
            const sid = layout.groupScenes[t][gi];
            if (!sid) return null;
            const ys = g.map((c) => layout.y[c][t]!).filter((v) => v != null);
            const top = Math.min(...ys);
            const bot = Math.max(...ys);
            const sc = sceneById.get(sid);
            return (
              <g key={`b${t}-${gi}`}>
                <rect x={xOf(t) - SEG / 2 - 4} y={top - 9} width={SEG + 8} height={bot - top + 18} rx={8} fill="#000" opacity={0.045} />
                {!compact && sc?.location && (
                  <text x={xOf(t)} y={bot + 20} textAnchor="middle" fontSize={8.5} fill="#888">
                    {sc.location}
                  </text>
                )}
              </g>
            );
          }),
        )}
      {relPaths.filter((r, i) => r && style!.relationships[i].kind === 'band')}
      {Object.keys(layout.y).map((c) => {
        const ls = style?.lineStyles[c];
        if (ls?.hidden) return null;
        const w = ls?.width ?? 3;
        const dash = ls?.dash === 'dashed' ? '10 6' : ls?.dash === 'dotted' ? '2 5' : undefined;
        const isSel = props.selectedCharacter === c || hover === c;
        const op = dim && !highlight.has(c) ? 0.2 : twined.has(c) ? 0.55 : 1;
        return (
          <g key={c} opacity={op} data-char={c}>
            {isSel && linePaths(layout.y[c]).map((d, i) => <path key={`h${i}`} d={d} fill="none" stroke="#ffd54f" strokeWidth={w + 7} strokeLinecap="round" />)}
            {linePaths(layout.y[c]).map((d, i) => (
              <path key={i} d={d} fill="none" stroke={charColor(script, c, style)} strokeWidth={compact ? w + 1 : w} strokeDasharray={dash} strokeLinecap="round" />
            ))}
          </g>
        );
      })}
      {relPaths.filter((r, i) => r && style!.relationships[i].kind === 'twine')}
      {!compact &&
        Object.keys(layout.y).map((c) => {
          const ys = layout.y[c];
          const first = ys.findIndex((v) => v != null);
          if (first < 0 || style?.lineStyles[c]?.hidden) return null;
          return (
            <text key={`n${c}`} x={xOf(first) - SEG / 2 - 6} y={ys[first]! + 4} textAnchor="end" fontSize={11} fontWeight={600} fill={charColor(script, c, style)}>
              {names.get(c) ?? c}
            </text>
          );
        })}
      {(style?.images ?? []).map((m) => (
        <image key={m.id} data-mark={m.id} href={m.href} x={m.x} y={m.y} width={m.w} height={m.h} preserveAspectRatio="xMidYMid meet"
          stroke={props.selectedMark === m.id ? '#f90' : undefined} />
      ))}
      {(style?.icons ?? []).map((m) => (
        <text key={m.id} data-mark={m.id} x={m.x} y={m.y} fontSize={m.size} textAnchor="middle" dominantBaseline="central"
          style={{ outline: props.selectedMark === m.id ? '1px dashed #f90' : undefined }}>
          {m.icon}
        </text>
      ))}
      {(style?.texts ?? []).map((m) => (
        <text key={m.id} data-mark={m.id} x={m.x} y={m.y} fontSize={m.size} fill={m.color} fontStyle="italic"
          textDecoration={props.selectedMark === m.id ? 'underline' : undefined}>
          {m.text}
        </text>
      ))}
      {props.region && (
        <rect x={props.region.x0} y={props.region.y0} width={props.region.x1 - props.region.x0} height={props.region.y1 - props.region.y0}
          fill="#2e86ab" opacity={0.08} stroke="#2e86ab" strokeDasharray="6 4" />
      )}
      {props.path && <polyline points={props.path.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#d1495b" strokeWidth={2} strokeDasharray="4 3" />}
      {drag?.kind === 'region' && (
        <rect
          x={Math.min(drag.start.x, drag.cur.x)} y={Math.min(drag.start.y, drag.cur.y)}
          width={Math.abs(drag.cur.x - drag.start.x)} height={Math.abs(drag.cur.y - drag.start.y)}
          fill="#2e86ab" opacity={0.1} stroke="#2e86ab" strokeDasharray="6 4"
        />
      )}
      {drag?.kind === 'sketch' && <polyline points={drag.pts.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#d1495b" strokeWidth={2} />}
      {drag?.kind === 'gesture' && (
        <g pointerEvents="none">
          {drag.mode === 'straighten' ? (
            <line x1={xOf(drag.t)} x2={drag.cur.x} y1={drag.fromY} y2={drag.fromY} stroke="#333" strokeWidth={2} strokeDasharray="4 3" />
          ) : (
            <line x1={xOf(drag.t)} x2={xOf(drag.t)} y1={drag.fromY} y2={drag.cur.y} stroke="#333" strokeWidth={1.5} strokeDasharray="4 3" />
          )}
          <circle cx={drag.mode === 'straighten' ? drag.cur.x : xOf(drag.t)} cy={drag.mode === 'straighten' ? drag.fromY : drag.cur.y} r={6}
            fill={drag.mode === 'space' ? '#999' : charColor(script, drag.character, style)} stroke="#fff" strokeWidth={2} />
        </g>
      )}
    </svg>
  );
}
