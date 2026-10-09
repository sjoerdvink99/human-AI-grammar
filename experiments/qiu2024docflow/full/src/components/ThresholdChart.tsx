// process 3: threshold_chart — line chart of sorted relevance_scores with a draggable cutoff.
import { useRef, useState } from 'react';

const W = 360, H = 150, M = { l: 34, r: 8, t: 8, b: 22 };

export function ThresholdChart({ scores, threshold, onChange, titleOf }: {
  scores: { id: string; score: number }[];
  threshold: number;
  onChange: (t: number) => void;
  titleOf: (id: string) => string;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const n = scores.length;
  if (!n) return null;
  const lo = Math.min(0, ...scores.map((s) => s.score));
  const x = (i: number) => M.l + (i / Math.max(1, n - 1)) * (W - M.l - M.r);
  const y = (v: number) => M.t + (1 - (v - lo) / (1 - lo || 1)) * (H - M.t - M.b);
  const inv = (py: number) => Math.round((lo + (1 - (py - M.t) / (H - M.t - M.b)) * (1 - lo)) * 1000) / 1000;
  const cutoffRank = scores.filter((s) => s.score >= threshold).length;
  const path = scores.map((s, i) => `${i ? 'L' : 'M'}${x(i)},${y(s.score)}`).join('');
  const toLocal = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { px: ((e.clientX - r.left) / r.width) * W, py: ((e.clientY - r.top) / r.height) * H };
  };
  const near = scores.slice(Math.max(0, cutoffRank - 3), cutoffRank + 3);
  return (
    <div className="threshold nodrag">
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        onPointerMove={(e) => {
          const { px, py } = toLocal(e);
          if (drag) onChange(Math.max(lo, Math.min(1, inv(py))));
          const i = Math.round(((px - M.l) / (W - M.l - M.r)) * (n - 1));
          setHover(i >= 0 && i < n ? i : null);
        }}
        onPointerUp={() => setDrag(false)}
        onPointerLeave={() => { setDrag(false); setHover(null); }}
      >
        <rect x={M.l} y={y(1)} width={W - M.l - M.r} height={y(threshold) - y(1)} className="kept-area" />
        {[lo, (lo + 1) / 2, 1].map((t) => (
          <g key={t}><line x1={M.l - 3} x2={M.l} y1={y(t)} y2={y(t)} stroke="#999" /><text x={M.l - 5} y={y(t) + 3} textAnchor="end" className="tick">{t.toFixed(2)}</text></g>
        ))}
        <text x={W / 2} y={H - 4} textAnchor="middle" className="tick">documents ranked by relevance ({n})</text>
        <path d={path} className="score-line" />
        <line
          x1={M.l} x2={W - M.r} y1={y(threshold)} y2={y(threshold)}
          className="cutoff" onPointerDown={(e) => { e.stopPropagation(); setDrag(true); }}
        />
        <text x={W - M.r - 2} y={y(threshold) - 4} textAnchor="end" className="cutoff-label">cutoff {threshold.toFixed(3)} · {cutoffRank} kept</text>
        {hover != null && <circle cx={x(hover)} cy={y(scores[hover].score)} r={3.5} className="hover-dot" />}
      </svg>
      {hover != null && <div className="hover-tip">#{hover + 1} · {scores[hover].score.toFixed(3)} · {titleOf(scores[hover].id)}</div>}
      <div className="near-cutoff">
        <div className="muted">Around the cutoff (click to set cutoff there):</div>
        {near.map((s, i) => {
          const rank = Math.max(0, cutoffRank - 3) + i;
          return (
            <div key={s.id} className={`near ${rank < cutoffRank ? 'in' : 'out'}`} onClick={() => onChange(s.score)} title="set cutoff to this score">
              <span className="num">{s.score.toFixed(3)}</span> {titleOf(s.id)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
