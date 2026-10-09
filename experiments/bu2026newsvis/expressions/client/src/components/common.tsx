import { useState, useCallback, type ReactNode } from 'react';
import type { SaliencyGrid, Rect, TextLayout } from '../../../shared/types.ts';

/** Loading / error state for one transformation. */
export function useTask() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(null); }
  }, []);
  return { busy, error, run, setError };
}

export function Status({ busy, error }: { busy: string | null; error: string | null }) {
  if (busy) return <div className="status busy"><span className="spinner" /> {busy}…</div>;
  if (error) return <div className="status error">⚠ {error}</div>;
  return null;
}

/** Labels a UI region with the design step(s) it implements. */
export function Step({ op, children }: { op: string; children?: ReactNode }) {
  return <span className="step-tag" title="Design transformation">{op}{children}</span>;
}

export function SvgImage({ svg, className }: { svg: string; className?: string }) {
  return <img className={className} alt="illustration" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} />;
}

/** Saliency grid shown as a heat overlay, with optional regions and a text layout box. */
export function SaliencyOverlay({ grid, regions, layout, show = true }: { grid?: SaliencyGrid; regions?: Rect[]; layout?: TextLayout; show?: boolean }) {
  if (!show) return null;
  const rows = grid?.length ?? 0, cols = grid?.[0]?.length ?? 0;
  return (
    <svg className="overlay" viewBox="0 0 1 1" preserveAspectRatio="none">
      {grid?.map((r, i) => r.map((v, j) => (
        <rect key={`${i}-${j}`} x={j / cols} y={i / rows} width={1 / cols} height={1 / rows} fill={`rgba(255,${Math.round(200 - 200 * v)},0,${v * 0.55})`} />
      )))}
      {regions?.map((r, i) => <rect key={`r${i}`} x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke="#ff2d55" strokeWidth={0.006} vectorEffect="non-scaling-stroke" />)}
      {layout && <rect x={layout.textBox.x} y={layout.textBox.y} width={layout.textBox.w} height={layout.textBox.h} fill="rgba(0,160,255,0.18)" stroke="#00a0ff" strokeDasharray="0.01 0.01" strokeWidth={0.004} />}
      {layout?.anchor && <circle cx={layout.anchor.x} cy={layout.anchor.y} r={0.01} fill="#00a0ff" />}
    </svg>
  );
}
