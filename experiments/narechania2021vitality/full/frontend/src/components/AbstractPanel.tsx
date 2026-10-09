import { useState } from 'react'
import { searchByAbstract } from '../api'
import type { Paper, ScoredPaper, WorkingAbstract } from '../types'
import { PaperTable } from './PaperTable'

/**
 * Process 4: working_abstract_1 -> [model_1 translate] -> query_embedding_1
 * -> [tool_6 match] -> abstract_results_1.
 */
interface Props {
  papers: Paper[]
  saved: Set<number>
  onToggleSave: (id: number) => void
}

export function AbstractPanel({ papers, saved, onToggleSave }: Props) {
  const [draft, setDraft] = useState<WorkingAbstract>({ title: '', abstract: '' })
  const [results, setResults] = useState<ScoredPaper[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const words = draft.abstract.trim().split(/\s+/).filter(Boolean).length

  const run = async () => {
    setLoading(true)
    setError(null)
    try {
      setResults((await searchByAbstract(draft)).results)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="panel">
      <label className="block">Working title
        <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Title of your work in progress" />
      </label>
      <label className="block">Abstract
        <textarea rows={7} value={draft.abstract} onChange={(e) => setDraft({ ...draft, abstract: e.target.value })}
          placeholder="Paste or write your abstract (at least 10 words)" />
      </label>
      <div className="row-between">
        <span className="muted small">{words} words</span>
        <button className="primary" disabled={loading || words < 10} onClick={run}>
          {loading ? 'Embedding abstract…' : results ? 'Search again' : 'Find related papers'}
        </button>
      </div>
      {loading && <div className="muted small">The embedding model reads your text; this can take 10–30 s.</div>}
      {error && <div className="error">{error}</div>}
      {results && !loading && (
        <PaperTable
          rows={results.map((r) => ({ paper: papers[r.id], score: r.score }))}
          saved={saved}
          onToggleSave={onToggleSave}
          showScore
          compact
        />
      )}
    </div>
  )
}
