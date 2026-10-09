import { useState } from 'react'
import { exportSaved } from '../api'
import type { Paper } from '../types'

/** Process 6: saved_papers_1 -> [tool_7 translate] -> saved_papers_json_1. */
interface Props {
  papers: Paper[]
  saved: number[]
  onRemove: (id: number) => void
  onClear: () => void
}

export function SavedPanel({ papers, saved, onRemove, onClear }: Props) {
  const [json, setJson] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const doExport = async () => {
    setError(null)
    try {
      const body = JSON.stringify(await exportSaved(saved), null, 2)
      setJson(body)
      const url = URL.createObjectURL(new Blob([body], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url
      a.download = 'saved_papers.json'
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="panel">
      <div className="row-between">
        <strong>Saved papers ({saved.length})</strong>
        <span>
          {saved.length > 0 && <button className="link" onClick={onClear}>clear</button>}
          <button className="primary" disabled={!saved.length} onClick={doExport}>Export JSON</button>
        </span>
      </div>
      {saved.length === 0 && <div className="muted">Save papers with ☆ from search results, the collection table, or a scatterplot selection.</div>}
      <ul className="saved-list">
        {saved.map((id) => (
          <li key={id}>
            <span>{papers[id].title} <span className="muted">({papers[id].year})</span></span>
            <button className="link" onClick={() => onRemove(id)}>remove</button>
          </li>
        ))}
      </ul>
      {error && <div className="error">{error}</div>}
      {json && (
        <details>
          <summary>Last export ({saved.length} papers)</summary>
          <pre className="json">{json}</pre>
        </details>
      )}
    </div>
  )
}
