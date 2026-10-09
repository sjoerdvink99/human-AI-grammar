// Minimal SVG charts (tool_7 translate on the client side).

export const ORIGINAL = '#718096'
export const DEBIASED = '#38a169'

export type Series = { name: string; color: string; values: (number | null)[] }

/** Vertical grouped bars over categories (histograms, category counts, binned relationships). */
export function GroupedBars({
  categories,
  series,
  height = 190,
  yLabel,
  format = (v: number) => String(v),
}: {
  categories: string[]
  series: Series[]
  height?: number
  yLabel?: string
  format?: (v: number) => string
}) {
  const width = 380
  const m = { l: 44, r: 8, t: 10, b: 54 }
  const iw = width - m.l - m.r
  const ih = height - m.t - m.b
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null))
  const max = Math.max(...all, 0) || 1
  const min = Math.min(...all, 0)
  const span = max - min || 1
  const y = (v: number) => m.t + ih - ((v - min) / span) * ih
  const bw = iw / categories.length
  const sw = (bw * 0.8) / series.length
  const ticks = [min, min + span / 2, max]
  const rotate = categories.length > 6 || categories.some((c) => c.length > 8)
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="chart">
      {ticks.map((t, i) => (
        <g key={i}>
          <line x1={m.l} x2={width - m.r} y1={y(t)} y2={y(t)} className="grid" />
          <text x={m.l - 4} y={y(t)} className="tick" textAnchor="end" dy="0.35em">
            {format(t)}
          </text>
        </g>
      ))}
      {categories.map((c, i) => (
        <g key={c + i}>
          {series.map((s, j) => {
            const v = s.values[i]
            if (v === null || v === undefined) return null
            const top = y(Math.max(v, 0))
            return (
              <rect key={s.name} x={m.l + i * bw + bw * 0.1 + j * sw} y={top} width={Math.max(sw - 1, 1)} height={Math.abs(y(v) - y(0))} fill={s.color}>
                <title>{`${s.name} · ${c}: ${format(v)}`}</title>
              </rect>
            )
          })}
          <text
            className="tick"
            transform={`translate(${m.l + i * bw + bw / 2},${m.t + ih + 10}) rotate(${rotate ? -40 : 0})`}
            textAnchor={rotate ? 'end' : 'middle'}
            dy="0.35em"
          >
            {c.length > 12 ? c.slice(0, 11) + '…' : c}
          </text>
        </g>
      ))}
      {yLabel && (
        <text className="tick" transform={`translate(10,${m.t + ih / 2}) rotate(-90)`} textAnchor="middle">
          {yLabel}
        </text>
      )}
    </svg>
  )
}

export function Legend({ series }: { series: { name: string; color: string }[] }) {
  return (
    <div className="legend">
      {series.map((s) => (
        <span key={s.name}>
          <i style={{ background: s.color }} /> {s.name}
        </span>
      ))}
    </div>
  )
}

/** Horizontal diverging bar for one metric value around an ideal value. */
export function MetricBar({ value, ideal = 0, range = 0.5, color }: { value: number | null; ideal?: number; range?: number; color: string }) {
  const w = 110
  if (value === null) return <svg width={w} height={12} />
  const clamp = Math.max(-1, Math.min(1, (value - ideal) / range))
  const mid = w / 2
  const x = clamp >= 0 ? mid : mid + clamp * mid
  return (
    <svg width={w} height={12} className="metricbar">
      <line x1={mid} x2={mid} y1={0} y2={12} stroke="#a0aec0" />
      <rect x={x} y={2} width={Math.abs(clamp) * mid} height={8} fill={color} />
    </svg>
  )
}
