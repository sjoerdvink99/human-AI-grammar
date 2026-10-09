// dataset_1 + data_summary (v1 / v2) view.
import type { DataSummary, Dataset } from '../types'

function fmt(v: unknown) {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2)
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T00:00:00$/.test(v)) return v.slice(0, 10)
  return String(v)
}

export function DataPanel({ dataset, summary, enriched }: { dataset: Dataset; summary: DataSummary | null; enriched: boolean }) {
  return (
    <div className="data-panel">
      <div className="data-title">{dataset.name} <span className="muted">· {dataset.rows.length} rows</span></div>
      {summary?.dataset_description && <p className="small">{summary.dataset_description}</p>}
      {!enriched && summary && <p className="muted small">Enriching summary with the model…</p>}
      {summary && (
        <ul className="field-list">
          {summary.fields.map((f) => (
            <li key={f.name}>
              <div>
                <b>{f.name}</b> <span className="tag">{f.dtype}</span>
                {f.semantic_type && <span className="tag sem">{f.semantic_type}</span>}
              </div>
              {f.description && <div className="small">{f.description}</div>}
              <div className="muted small">
                {f.min !== undefined && <>range {fmt(f.min)} – {fmt(f.max)} · </>}
                {f.n_unique} unique
                {f.top_values && <> · e.g. {f.top_values.slice(0, 3).map((t) => t.value).join(', ')}</>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary className="small">Preview rows</summary>
        <div className="table-wrap">
          <table>
            <thead><tr>{Object.keys(dataset.rows[0] ?? {}).map((k) => <th key={k}>{k}</th>)}</tr></thead>
            <tbody>
              {dataset.rows.slice(0, 20).map((r, i) => (
                <tr key={i}>{Object.keys(dataset.rows[0]).map((k) => <td key={k}>{fmt(r[k])}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
