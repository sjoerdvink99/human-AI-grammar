// r14 overview map: projection (r9) points + cluster region shapes (r13), coloured by error rate.
// [human select] (process 3): click a region or point to select its cluster (r16).
import { useState } from 'react';
import type { Run } from '../api';

export function OverviewMap({ run, selected, onSelect }: { run: Run; selected: number | null; onSelect: (c: number) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const S = 1000;
  const map = (v: number) => 50 + v * (S - 100);
  const hovered = run.points.find((p) => p.id === hover);
  return (
    <div className="map">
      <svg viewBox={`0 0 ${S} ${S}`} role="img" aria-label="Overview map of clusters">
        {run.overview.shapes.map((s) => (
          <path
            key={s.cluster}
            d={s.path}
            fill={s.color}
            fillOpacity={selected === s.cluster ? 0.75 : 0.45}
            stroke={selected === s.cluster ? '#111' : '#64748b'}
            strokeWidth={selected === s.cluster ? 4 : 1.5}
            strokeLinejoin="round"
            onClick={() => onSelect(s.cluster)}
            style={{ cursor: 'pointer' }}
          />
        ))}
        {run.points.map((p) => {
          const wrong = p.prediction !== p.label;
          return (
            <g key={p.id} onClick={() => onSelect(p.cluster)} onMouseEnter={() => setHover(p.id)} onMouseLeave={() => setHover(null)} style={{ cursor: 'pointer' }}>
              {wrong ? (
                <path d={`M${map(p.x) - 9},${map(p.y) - 9}L${map(p.x) + 9},${map(p.y) + 9}M${map(p.x) + 9},${map(p.y) - 9}L${map(p.x) - 9},${map(p.y) + 9}`} stroke="#991b1b" strokeWidth={4} />
              ) : (
                <circle cx={map(p.x)} cy={map(p.y)} r={8} fill="#1e293b" stroke="#fff" strokeWidth={2} />
              )}
            </g>
          );
        })}
        {run.overview.regions.map((r) => (
          <text key={r.cluster} x={map(r.centroid[0])} y={map(r.centroid[1]) - 22} textAnchor="middle" className="map-label">
            C{r.cluster}
          </text>
        ))}
      </svg>
      {hovered && (
        <div className="tooltip">
          <img src={hovered.url} alt="" />
          <div>
            <b>{hovered.id}</b> · cluster C{hovered.cluster}
            <br />
            true: {hovered.label} · predicted: {hovered.prediction} ({Math.round(hovered.confidence * 100)}%)
          </div>
        </div>
      )}
      <div className="legend">
        <span><svg width="14" height="14"><circle cx="7" cy="7" r="5" fill="#1e293b" /></svg> correct</span>
        <span><svg width="14" height="14"><path d="M2,2L12,12M12,2L2,12" stroke="#991b1b" strokeWidth="2.5" /></svg> misclassified</span>
        <span className="ramp">region error rate <i style={{ background: 'linear-gradient(90deg, rgb(226,232,240), rgb(185,28,28))' }} /> 0 → 100%</span>
      </div>
    </div>
  );
}
