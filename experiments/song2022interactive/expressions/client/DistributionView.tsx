import type { Distribution } from '../shared/views';

/** (result_distribution_1: artifact visual) — small bar charts summarising the matches. */
export function DistributionView({ dists }: { dists: Distribution[] }) {
  return (
    <div className="dists">
      {dists.map((d) => {
        const max = Math.max(1, ...d.bars.map((b) => b.count));
        return (
          <div key={d.title} className="dist">
            <h4>{d.title}</h4>
            {d.bars.length === 0 && <p className="muted">—</p>}
            {d.bars.map((b) => (
              <div key={b.key} className="bar-row">
                <span className="bar-key">{b.key}</span>
                <span className="bar" style={{ width: `${(b.count / max) * 100}%` }} />
                <span className="bar-val">{b.count}</span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
