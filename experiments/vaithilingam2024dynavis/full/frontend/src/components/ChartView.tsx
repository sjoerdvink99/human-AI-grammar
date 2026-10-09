// tool_4 translate: render chart_spec + (transformed) data as a visual.
import { useEffect, useRef, useState } from 'react'
import embed, { type Result } from 'vega-embed'
import type { Row, VLSpec } from '../types'
import { withData } from '../tools/specTools'

export function ChartView({ spec, rows }: { spec: VLSpec; rows: Row[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let result: Result | undefined
    let cancelled = false
    setError(null)
    embed(ref.current!, withData(spec, rows) as never, { actions: { export: true, source: false, compiled: false, editor: false }, renderer: 'svg' })
      .then((r) => {
        if (cancelled) r.finalize()
        else result = r
      })
      .catch((e) => !cancelled && setError(String(e?.message ?? e)))
    return () => {
      cancelled = true
      result?.finalize()
    }
  }, [spec, rows])

  return (
    <div className="chart-view">
      <div ref={ref} />
      {error && <div className="error">Render error: {error}</div>}
    </div>
  )
}
