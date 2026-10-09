import { useEffect, useRef, useState, useCallback } from 'react';
import type { View } from 'vega';
import type { BoundAnimation, ChartSettings, NarrationSegment, Table, TextLayout, WordTimings } from '../../../shared/types.ts';
import { renderChart } from '../tools/vega.ts';
import { extractScenegraph, type SceneIndex } from '../tools/scenegraph.ts';
import { applyEffect, resetEffects } from '../tools/animation.ts';

export interface ChartPlayerProps {
  spec: Record<string, unknown>;
  data: Table;
  settings?: ChartSettings;
  bound?: BoundAnimation[];
  segments?: NarrationSegment[];
  timings?: WordTimings[];
  /** annotation_layouts keyed by plan id (normalized rects) */
  layouts?: Record<string, TextLayout>;
  /** plan ids to play; default: all bound animations in order */
  sequence?: string[];
  autoPlay?: boolean;
  controls?: boolean;
  onEnd?: () => void;
  onReady?: (view: View, scene: SceneIndex, svg: SVGSVGElement | null) => void;
  className?: string;
}

const estimate = (text: string) => Math.max(1.5, text.split(/\s+/).length / 2.6);

/**
 * tool_5 execute: plays bound animations on the rendered chart, synchronised with narration audio
 * and word timings. Produces the animated chart (animated_chart_1 / _2) and visualization clips.
 */
export function ChartPlayer(p: ChartPlayerProps) {
  const host = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<SceneIndex | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [size, setSize] = useState({ w: 640, h: 400 });
  const [ready, setReady] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [cursor, setCursor] = useState<{ idx: number; t: number } | null>(null);
  const [playing, setPlaying] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const raf = useRef<number>(0);

  const list = (p.bound ?? []).filter((b) => !p.sequence || p.sequence.includes(b.plan.id));
  const durOf = (b: BoundAnimation) => p.segments?.find((s) => s.planId === b.plan.id)?.duration ?? estimate(b.plan.narration);

  // Render the chart (tool_3 execute) and build the scenegraph index.
  useEffect(() => {
    let view: View | null = null;
    let cancelled = false;
    setReady(false); setRenderError(null);
    const el = host.current!;
    el.innerHTML = '';
    renderChart(el, p.spec as any, p.data, p.settings).then((v) => {
      if (cancelled) { v.finalize(); return; }
      view = v;
      const svg = el.querySelector('svg');
      svgRef.current = svg;
      if (svg) { svg.style.transition = 'none'; setSize({ w: Number(svg.getAttribute('width')), h: Number(svg.getAttribute('height')) }); }
      const scene = extractScenegraph(v, svg);
      sceneRef.current = scene;
      setReady(true);
      p.onReady?.(v, scene, svg);
    }).catch((e) => setRenderError(String(e?.message ?? e)));
    return () => { cancelled = true; view?.finalize(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(p.spec), p.data, JSON.stringify(p.settings)]);

  const stop = useCallback(() => {
    cancelAnimationFrame(raf.current);
    audio.current?.pause();
    setPlaying(false);
  }, []);

  const playFrom = useCallback((startIdx: number) => {
    if (!sceneRef.current || !list.length) return;
    stop();
    setPlaying(true);
    let idx = startIdx;
    let segStart = performance.now();
    const startSeg = () => {
      segStart = performance.now();
      const url = p.segments?.find((s) => s.planId === list[idx].plan.id)?.url;
      audio.current?.pause();
      if (url) { audio.current = new Audio(url); audio.current.play().catch(() => undefined); }
    };
    startSeg();
    const tick = () => {
      const b = list[idx];
      const d = durOf(b) + 0.6;
      const t = (performance.now() - segStart) / 1000;
      if (t >= d) {
        idx++;
        if (idx >= list.length) {
          setPlaying(false); setCursor({ idx: list.length - 1, t: d });
          p.onEnd?.();
          return;
        }
        startSeg();
      } else {
        applyEffect(b, t / d, sceneRef.current!, svgRef.current);
        setCursor({ idx, t });
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.map((b) => b.plan.id).join(','), p.segments, stop]);

  useEffect(() => () => stop(), [stop]);
  useEffect(() => { if (ready && p.autoPlay && list.length) playFrom(0); /* eslint-disable-next-line */ }, [ready, p.autoPlay]);
  useEffect(() => { if (!playing && sceneRef.current && cursor === null) resetEffects(sceneRef.current, svgRef.current); }, [playing, cursor]);

  const current = cursor ? list[cursor.idx] : null;
  const words = current ? p.timings?.find((w) => w.planId === current.plan.id)?.words ?? [] : [];
  const layout = current ? p.layouts?.[current.plan.id] : undefined;
  const showCallout = current && (current.plan.annotation || current.plan.effect === 'annotate');
  const box = layout
    ? { x: layout.textBox.x * size.w, y: layout.textBox.y * size.h, w: layout.textBox.w * size.w, h: layout.textBox.h * size.h }
    : current?.bounds ? { x: Math.max(4, current.bounds.x + current.bounds.w / 2 - 110), y: Math.max(4, current.bounds.y - 64), w: 220, h: 44 } : null;
  const anchor = layout?.anchor ? { x: layout.anchor.x * size.w, y: layout.anchor.y * size.h }
    : current?.bounds ? { x: current.bounds.x + current.bounds.w / 2, y: current.bounds.y } : null;

  return (
    <div className={`chart-player ${p.className ?? ''}`}>
      <div className="chart-stage" style={{ width: size.w, height: size.h }}>
        <div ref={host} className="chart-host" />
        <svg className="chart-overlay" width={size.w} height={size.h}>
          {current?.points?.map((pt, i) => (
            <circle key={i} cx={pt.x + pt.w / 2} cy={pt.y + pt.h / 2} r={6 + 3 * Math.abs(Math.sin((cursor?.t ?? 0) * 4))} fill="none" stroke="#ff9f0a" strokeWidth={3} />
          ))}
          {showCallout && box && (
            <g className="callout">
              {anchor && <line x1={box.x + box.w / 2} y1={box.y + box.h} x2={anchor.x} y2={anchor.y} stroke="#1d1d1f" strokeWidth={1.5} />}
              <foreignObject x={box.x} y={box.y} width={box.w} height={box.h}>
                <div className="callout-box">{current!.plan.annotation || current!.plan.narration.slice(0, 60)}</div>
              </foreignObject>
            </g>
          )}
        </svg>
      </div>
      {renderError && <div className="status error">Render error: {renderError}</div>}
      {current && (
        <div className="caption">
          {words.length
            ? words.map((w, i) => <span key={i} className={cursor && cursor.t >= w.start && cursor.t < w.end ? 'word on' : cursor && cursor.t >= w.end ? 'word done' : 'word'}>{w.word} </span>)
            : current.plan.narration}
        </div>
      )}
      {p.controls !== false && list.length > 0 && (
        <div className="player-controls">
          {!playing ? <button onClick={() => playFrom(0)} disabled={!ready}>▶ Play</button> : <button onClick={stop}>■ Stop</button>}
          {list.map((b, i) => (
            <button key={b.plan.id} className={`chip ${cursor?.idx === i ? 'active' : ''}`} disabled={!ready} onClick={() => { stop(); setCursor({ idx: i, t: 0 }); setTimeout(() => playFrom(i)); }}>
              {i + 1}. {b.plan.effect}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
