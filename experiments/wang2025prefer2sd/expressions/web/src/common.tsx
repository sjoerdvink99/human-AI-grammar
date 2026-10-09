import { POOLS, POOL_LABELS, type Attire, type PoolName, type SdMetrics } from "../../shared/types.ts";

export const POOL_COLORS: Record<PoolName, string> = {
  style: "#4e79a7",
  social: "#f28e2b",
  popular: "#59a14f",
  explore: "#b07aa1",
};

export function AttireThumb({ a, size = 44, title }: { a?: Attire; size?: number; title?: string }) {
  if (!a) return null;
  return (
    <img
      className="thumb"
      width={size}
      height={size}
      title={title ?? `${a.id} · ${a.name} (${a.category}) · ${a.price} gems`}
      src={`data:image/svg+xml;utf8,${encodeURIComponent(a.svg)}`}
    />
  );
}

/** Stacked horizontal bar for a pool ratio or pool mix */
export function RatioBar({ weights, width = 120 }: { weights: Record<PoolName, number>; width?: number }) {
  let x = 0;
  return (
    <svg width={width} height={10} className="ratiobar">
      {POOLS.map((k) => {
        const w = (weights[k] ?? 0) * width;
        const el = <rect key={k} x={x} width={w} height={10} fill={POOL_COLORS[k]}><title>{`${POOL_LABELS[k]} ${(weights[k] * 100).toFixed(0)}%`}</title></rect>;
        x += w;
        return el;
      })}
    </svg>
  );
}

export function PoolLegend() {
  return (
    <div className="legend">
      {POOLS.map((k) => (
        <span key={k}>
          <i style={{ background: POOL_COLORS[k] }} /> {POOL_LABELS[k]}
        </span>
      ))}
    </div>
  );
}

export function Meter({ label, value, compare }: { label: string; value: number; compare?: number }) {
  return (
    <div className="meter">
      <span className="mlabel">{label}</span>
      <span className="mtrack">
        <span className="mfill" style={{ width: `${Math.round(value * 100)}%` }} />
        {compare !== undefined && <span className="mcompare" style={{ left: `${Math.round(compare * 100)}%` }} title={`previous: ${compare.toFixed(2)}`} />}
      </span>
      <span className="mvalue">{value.toFixed(2)}</span>
    </div>
  );
}

/** sd_metrics shown as meters, optionally against a previous round */
export function SdMetricsView({ m, prev }: { m: SdMetrics; prev?: SdMetrics }) {
  return (
    <div className="sdm">
      <Meter label="Similarity" value={m.similarity} compare={prev?.similarity} />
      <Meter label="Diversity" value={m.diversity} compare={prev?.diversity} />
      <Meter label="Novelty" value={m.novelty} compare={prev?.novelty} />
      <Meter label="Social share" value={m.social_share} compare={prev?.social_share} />
      <div className="meter">
        <span className="mlabel">Pool mix</span>
        <RatioBar weights={m.pool_mix} width={140} />
      </div>
    </div>
  );
}

export function Spinner({ text }: { text: string }) {
  return (
    <div className="spinner">
      <span className="dot" /> {text}
    </div>
  );
}
