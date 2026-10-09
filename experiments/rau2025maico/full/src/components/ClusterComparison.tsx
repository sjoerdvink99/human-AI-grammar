import * as d3 from 'd3';
import type { ClusterSummary } from '../../shared/cluster.ts';
import { MODEL_IDS, MODEL_LABELS, PITCH_CLASS_NAMES } from '../../shared/types.ts';
import { CATEGORICAL } from '../colors.ts';
import { clusterColor } from '../encoding.ts';

const W = 230;

/** cluster_comparison: side-by-side small multiples of model distribution, note density and harmony. */
export function ClusterComparison({ summaries }: { summaries: ClusterSummary[] }) {
  const allDens = summaries.flatMap((s) => s.densities);
  const densExtent = [Math.min(...allDens, 0), Math.max(...allDens, 1)] as [number, number];
  const bins = d3.bin().domain(densExtent).thresholds(10);
  const binned = summaries.map((s) => bins(s.densities));
  const maxBin = Math.max(1, ...binned.flat().map((b) => b.length));
  const maxChroma = Math.max(...summaries.flatMap((s) => s.chroma), 0.01);
  return (
    <div className="comparison">
      <div className="comparison-legend">
        Models:{' '}
        {MODEL_IDS.map((m, i) => (
          <span key={m} className="legend-item inline">
            <span className="swatch" style={{ background: CATEGORICAL[i] }} />
            {MODEL_LABELS[m]}
          </span>
        ))}
      </div>
      <div className="comparison-grid">
        {summaries.map((s, si) => {
          let acc = 0;
          return (
            <div key={s.cluster} className="comparison-col" style={{ borderTopColor: clusterColor(s.cluster) }}>
              <h3 style={{ color: clusterColor(s.cluster) }}>
                Cluster {s.cluster + 1} <span className="muted small">({s.size} samples)</span>
              </h3>
              <div className="small-title">Model distribution</div>
              <svg width={W} height={22}>
                {MODEL_IDS.map((m, i) => {
                  const w = (s.models[m] / Math.max(1, s.size)) * W;
                  const x = acc;
                  acc += w;
                  return w > 0 ? (
                    <rect key={m} x={x} width={w} height={22} fill={CATEGORICAL[i]}>
                      <title>{`${MODEL_LABELS[m]}: ${s.models[m]}`}</title>
                    </rect>
                  ) : null;
                })}
              </svg>
              <div className="small-title">Note density (notes/beat)</div>
              <svg width={W} height={70}>
                {binned[si].map((b, i) => {
                  const x = ((b.x0! - densExtent[0]) / (densExtent[1] - densExtent[0] || 1)) * W;
                  const w = ((b.x1! - b.x0!) / (densExtent[1] - densExtent[0] || 1)) * W;
                  const h = (b.length / maxBin) * 56;
                  return <rect key={i} x={x + 0.5} y={56 - h} width={Math.max(0, w - 1)} height={h} fill={clusterColor(s.cluster)} />;
                })}
                <line x1={0} x2={W} y1={56} y2={56} stroke="#999" />
                <text x={0} y={68} fontSize={9}>
                  {densExtent[0].toFixed(1)}
                </text>
                <text x={W} y={68} fontSize={9} textAnchor="end">
                  {densExtent[1].toFixed(1)}
                </text>
              </svg>
              <div className="small-title">Pitch-class profile · key ≈ {s.key}</div>
              <svg width={W} height={70}>
                {s.chroma.map((v, i) => {
                  const bw = W / 12;
                  const h = (v / maxChroma) * 54;
                  return (
                    <g key={i}>
                      <rect x={i * bw + 1} y={54 - h} width={bw - 2} height={h} fill={PITCH_CLASS_NAMES[i].includes('#') ? '#555' : '#999'} />
                      <text x={i * bw + bw / 2} y={66} fontSize={8} textAnchor="middle">
                        {PITCH_CLASS_NAMES[i]}
                      </text>
                    </g>
                  );
                })}
              </svg>
              <table className="mini">
                <tbody>
                  <tr><td>Mean density</td><td>{s.meanDensity.toFixed(2)}</td></tr>
                  <tr><td>Scale fit</td><td>{(s.meanScaleFit * 100).toFixed(0)}%</td></tr>
                  <tr><td>Stepwise motion</td><td>{(s.meanStepRatio * 100).toFixed(0)}%</td></tr>
                  <tr><td>Pitch range</td><td>{s.meanPitchRange.toFixed(1)} st</td></tr>
                  <tr><td>Mean temperature</td><td>{s.meanTemperature.toFixed(2)}</td></tr>
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
    </div>
  );
}
