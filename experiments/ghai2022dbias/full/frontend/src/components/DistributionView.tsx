import type { DistributionView as DV } from '../api'
import { DEBIASED, GroupedBars, Legend, ORIGINAL, type Series } from './charts'

/** distribution_view_1: the focused attribute's distribution or the focused edge's relationship. */
export default function DistributionView({ view, loading }: { view: DV | null; loading: boolean }) {
  if (loading) return <p className="muted">Loading chart…</p>
  if (!view) return <p className="muted">Click a node or an edge in the causal network to inspect it.</p>
  const series: Series[] = [{ name: 'original', color: ORIGINAL, values: view.original }]
  if (view.debiased) series.push({ name: 'debiased', color: DEBIASED, values: view.debiased })
  const title =
    view.kind === 'node' ? (
      <>
        Distribution of <b>{view.attribute}</b>
      </>
    ) : (
      <>
        <b>{view.source}</b> → <b>{view.target}</b>: {view.measure} by {view.source}
      </>
    )
  return (
    <div>
      <div className="chart-title">{title}</div>
      <GroupedBars
        categories={view.bins}
        series={series}
        yLabel={view.kind === 'node' ? 'rows' : view.measure}
        format={(v) => (view.kind === 'node' ? String(Math.round(v)) : v.toFixed(2))}
      />
      <Legend series={series} />
    </div>
  )
}
