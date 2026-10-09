import { useEffect, useRef } from 'react';
import { CHECKS, type CheckId } from '../shared/checks';
import type { FeatureVector, Scores } from '../shared/types';

/** Diverging bars for r4 weights. */
export function WeightBars({ weights }: { weights: Record<string, number> }) {
  const max = Math.max(0.01, ...Object.values(weights).map(Math.abs));
  return (
    <div className="weights">
      {Object.entries(weights).map(([f, w]) => (
        <div key={f} className="wrow">
          <span className="wname">{f}</span>
          <span className="wbar">
            <span className="wneg">{w < 0 && <i style={{ width: `${(-w / max) * 100}%` }} />}</span>
            <span className="wpos">{w > 0 && <i style={{ width: `${(w / max) * 100}%` }} />}</span>
          </span>
          <span className="wval">{w.toFixed(2)}</span>
        </div>
      ))}
    </div>
  );
}

/** r9 / r10 as labelled values. */
export function FeatureList({ v }: { v: FeatureVector }) {
  return (
    <dl className="features">
      {Object.entries(v).map(([k, x]) => (<div key={k}><dt>{k}</dt><dd>{x}</dd></div>))}
    </dl>
  );
}

/** r12 / r13 / r14 as small bars per check. */
export function ScoreBars({ s, ids }: { s: Scores; ids?: CheckId[] }) {
  const keys = ids ?? (Object.keys(s.perCheck) as CheckId[]);
  return (
    <div className="scores">
      {keys.map((id) => {
        const x = s.perCheck[id];
        return (
          <div key={id} className="srow" title={CHECKS[id].description}>
            <span>{CHECKS[id].title}</span>
            <span className="sbar"><i style={{ width: `${(x ?? 0) * 100}%`, background: color(x) }} /></span>
            <span>{x == null ? '—' : x.toFixed(2)}</span>
          </div>
        );
      })}
      <div className="srow total"><span>Overall</span><span className="sbar"><i style={{ width: `${s.overall * 100}%`, background: color(s.overall) }} /></span><span>{s.overall.toFixed(2)}</span></div>
    </div>
  );
}
const color = (x?: number) => (x == null ? '#ccc' : x >= 0.7 ? '#2e7d32' : x >= 0.4 ? '#ed8f03' : '#c62828');

/** r16 shown inline; clicking a check row is the human select (r18). */
export function ReportView({ svg, selected, onSelect }: { svg: string; selected?: CheckId | null; onSelect?: (id: CheckId) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.innerHTML = svg;
    el.querySelectorAll<SVGGElement>('.check-row').forEach((g) => {
      const id = g.dataset.check as CheckId;
      if (id === selected) g.querySelector('rect')?.setAttribute('stroke', '#1565c0');
      if (id === selected) g.querySelector('rect')?.setAttribute('stroke-width', '2.5');
      if (onSelect) g.addEventListener('click', () => onSelect(id));
    });
  }, [svg, selected, onSelect]);
  return <div className="report" ref={ref} />;
}
