import { useRef } from "react";

/** r12: histogram of r10 scores; dragging/clicking sets r13 (threshold). */
export function ScoreHistogram({
  scores,
  threshold,
  onThreshold,
}: {
  scores: number[];
  threshold: number | null;
  onThreshold: (t: number | null) => void;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const W = 520, H = 130, P = 26, bins = 20;
  const lo = Math.min(0, ...scores), hi = Math.max(1, ...scores);
  const counts = new Array(bins).fill(0);
  scores.forEach((s) => counts[Math.min(bins - 1, Math.floor(((s - lo) / (hi - lo)) * bins))]++);
  const maxC = Math.max(1, ...counts);
  const x = (v: number) => P + ((v - lo) / (hi - lo)) * (W - 2 * P);
  const inv = (px: number) => lo + ((px - P) / (W - 2 * P)) * (hi - lo);
  const bw = (W - 2 * P) / bins;

  const setFromEvent = (e: React.PointerEvent) => {
    const rect = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    onThreshold(Math.max(lo, Math.min(hi, Math.round(inv(px) * 100) / 100)));
  };

  return (
    <div>
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        className="histogram"
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture?.(e.pointerId);
          setFromEvent(e);
        }}
        onPointerMove={(e) => e.buttons === 1 && setFromEvent(e)}
      >
        {counts.map((c, i) => {
          const binLo = lo + (i / bins) * (hi - lo);
          const kept = threshold === null || binLo + (hi - lo) / bins > threshold;
          const h = (c / maxC) * (H - 2 * P);
          return <rect key={i} x={P + i * bw + 1} y={H - P - h} width={bw - 2} height={h} className={kept ? "bar" : "bar dim"} />;
        })}
        <line x1={P} x2={W - P} y1={H - P} y2={H - P} className="axis" />
        {[lo, (lo + hi) / 2, hi].map((v) => (
          <text key={v} x={x(v)} y={H - 8} textAnchor="middle" className="tick">
            {v.toFixed(2)}
          </text>
        ))}
        <text x={P} y={12} className="tick">
          similarity score (r10) — drag to set threshold
        </text>
        {threshold !== null && (
          <g>
            <line x1={x(threshold)} x2={x(threshold)} y1={P - 6} y2={H - P} className="threshold" />
            <text x={x(threshold) + 4} y={P} className="tick strong">
              ≥ {threshold.toFixed(2)}
            </text>
          </g>
        )}
      </svg>
      <div className="row">
        <label>
          Threshold (r13){" "}
          <input
            type="number"
            step={0.01}
            value={threshold ?? ""}
            placeholder="none"
            onChange={(e) => onThreshold(e.target.value === "" ? null : Number(e.target.value))}
          />
        </label>
        {threshold !== null && (
          <button className="link" onClick={() => onThreshold(null)}>
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
