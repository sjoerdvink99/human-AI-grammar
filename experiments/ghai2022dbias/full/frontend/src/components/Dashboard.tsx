import type { Metrics, Round } from '../api'
import { DEBIASED, GroupedBars, Legend, MetricBar, ORIGINAL, type Series } from './charts'

type Row = { key: string; src: 'dataset' | 'model'; name: string; ideal: number; range: number; kind: 'fairness' | 'utility'; help: string }

const ROWS: Row[] = [
  { key: 'statistical_parity_difference', src: 'dataset', name: 'Data · statistical parity diff.', ideal: 0, range: 0.4, kind: 'fairness', help: 'P(favorable | B) − P(favorable | A) in the data' },
  { key: 'disparate_impact', src: 'dataset', name: 'Data · disparate impact', ideal: 1, range: 0.8, kind: 'fairness', help: 'P(favorable | B) / P(favorable | A); 1 = parity, < 0.8 is a common warning sign' },
  { key: 'statistical_parity_difference', src: 'model', name: 'Classifier · statistical parity diff.', ideal: 0, range: 0.4, kind: 'fairness', help: 'difference in predicted favorable rates (B − A)' },
  { key: 'equal_opportunity_difference', src: 'model', name: 'Classifier · equal opportunity diff.', ideal: 0, range: 0.4, kind: 'fairness', help: 'true-positive-rate difference (B − A)' },
  { key: 'average_odds_difference', src: 'model', name: 'Classifier · average odds diff.', ideal: 0, range: 0.4, kind: 'fairness', help: 'mean of TPR and FPR differences' },
  { key: 'individual_fairness', src: 'model', name: 'Classifier · individual fairness', ideal: 1, range: 0.5, kind: 'fairness', help: 'consistency of predictions among 5 nearest neighbours (1 = similar people treated alike)' },
  { key: 'accuracy', src: 'model', name: 'Classifier · accuracy', ideal: 0, range: 1, kind: 'utility', help: 'test-set accuracy (30% hold-out)' },
  { key: 'f1', src: 'model', name: 'Classifier · F1', ideal: 0, range: 1, kind: 'utility', help: 'test-set F1 for the favorable class' },
]

const fmt = (v: number | null | undefined) => (v === null || v === undefined ? '—' : v.toFixed(3))

function better(r: Row, o: number | null, d: number | null): string {
  if (o === null || d === null || Math.abs(o - d) < 1e-6) return ''
  if (r.kind === 'utility') return d > o ? 'good' : 'bad'
  return Math.abs(d - r.ideal) < Math.abs(o - r.ideal) ? 'good' : 'bad'
}

/** original_dashboard_1 (only original) and comparison_dashboard_1 (original vs debiased). */
export default function Dashboard({ original, debiased, rounds }: { original: Metrics; debiased: Metrics | null; rounds: Round[] }) {
  const g = original.groups
  const series: Series[] = [
    { name: 'original', color: ORIGINAL, values: [original.dataset.positive_rate_a, original.dataset.positive_rate_b, original.model.predicted_positive_rate_a, original.model.predicted_positive_rate_b] },
  ]
  if (debiased)
    series.push({ name: 'debiased', color: DEBIASED, values: [debiased.dataset.positive_rate_a, debiased.dataset.positive_rate_b, debiased.model.predicted_positive_rate_a, debiased.model.predicted_positive_rate_b] })

  return (
    <div className="dashboard">
      <p className="small">
        <b>A</b> = {g.a} ({g.size_a} rows) · <b>B</b> = {g.b} ({g.size_b} rows) · classifier: {original.classifier} · favorable = “{original.favorable}”
      </p>
      <table className="metrics">
        <thead>
          <tr>
            <th>Metric</th>
            <th>Original</th>
            {debiased && <th>Debiased</th>}
            <th title="bar: deviation from the ideal value">vs. ideal</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((r) => {
            const o = original[r.src][r.key] ?? null
            const d = debiased ? (debiased[r.src][r.key] ?? null) : null
            return (
              <tr key={r.src + r.key} className={r.kind}>
                <td title={r.help}>{r.name}</td>
                <td>{fmt(o)}</td>
                {debiased && <td className={better(r, o, d)}>{fmt(d)}</td>}
                <td>
                  {r.kind === 'fairness' ? (
                    <div className="bars">
                      <MetricBar value={o} ideal={r.ideal} range={r.range} color={ORIGINAL} />
                      {debiased && <MetricBar value={d} ideal={r.ideal} range={r.range} color={DEBIASED} />}
                    </div>
                  ) : (
                    <div className="bars">
                      <MetricBar value={o} ideal={0} range={1} color={ORIGINAL} />
                      {debiased && <MetricBar value={d} ideal={0} range={1} color={DEBIASED} />}
                    </div>
                  )}
                </td>
              </tr>
            )
          })}
          {debiased?.distortion && (
            <tr className="distortion">
              <td title="mean normalized change per cell between original and debiased data">Data distortion</td>
              <td>0.000</td>
              <td>{fmt(debiased.distortion.mean)}</td>
              <td className="small">
                {debiased.distortion.rows_changed}/{debiased.distortion.rows_total} rows changed
              </td>
            </tr>
          )}
        </tbody>
      </table>

      <div className="chart-title">Favorable-outcome rate per group</div>
      <GroupedBars categories={['data A', 'data B', 'clf. A', 'clf. B']} series={series} height={170} format={(v) => v.toFixed(2)} />
      <Legend series={series} />

      {debiased?.distortion && (
        <>
          <div className="chart-title">Distortion per attribute</div>
          <GroupedBars
            categories={Object.keys(debiased.distortion.per_attribute)}
            series={[{ name: 'debiased', color: DEBIASED, values: Object.values(debiased.distortion.per_attribute) }]}
            height={160}
            format={(v) => v.toFixed(3)}
          />
        </>
      )}

      {rounds.length > 0 && (
        <>
          <div className="chart-title">Debiasing rounds</div>
          <table className="rounds">
            <thead>
              <tr>
                <th>#</th>
                <th>Edits vs. refined model</th>
                <th>Data SPD</th>
                <th>Clf. SPD</th>
                <th>Accuracy</th>
                <th>Distortion</th>
              </tr>
            </thead>
            <tbody>
              <tr className="muted">
                <td>0</td>
                <td>original</td>
                <td>{fmt(original.dataset.statistical_parity_difference)}</td>
                <td>{fmt(original.model.statistical_parity_difference)}</td>
                <td>{fmt(original.model.accuracy)}</td>
                <td>0.000</td>
              </tr>
              {rounds.map((r) => (
                <tr key={r.round}>
                  <td>{r.round}</td>
                  <td className="small">{r.edits.join('; ') || 'none'}</td>
                  <td>{fmt(r.metrics.dataset.statistical_parity_difference)}</td>
                  <td>{fmt(r.metrics.model.statistical_parity_difference)}</td>
                  <td>{fmt(r.metrics.model.accuracy)}</td>
                  <td>{fmt(r.metrics.distortion?.mean)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  )
}
