import type { Paper, SimilaritySearch, SimilaritySettings } from '../types'
import { PaperTable } from './PaperTable'

/** Process 3: seed_papers_1 + similarity_settings_1 -> [tool_6 match] -> similarity_table_1. */
interface Props {
  papers: Paper[]
  seeds: number[]
  settings: SimilaritySettings
  onSettings: (s: SimilaritySettings) => void
  onRemoveSeed: (id: number) => void
  onClearSeeds: () => void
  onSearch: () => void
  loading: boolean
  error: string | null
  history: SimilaritySearch[]
  current: number
  onPickRound: (i: number) => void
  saved: Set<number>
  onToggleSave: (id: number) => void
  onSaveAll: (ids: number[]) => void
}

export function SimilarityPanel(p: Props) {
  const round = p.history[p.current]
  const s = p.settings
  return (
    <div className="panel">
      <div className="seeds">
        <div className="row-between">
          <strong>Seed papers ({p.seeds.length})</strong>
          {p.seeds.length > 0 && <button className="link" onClick={p.onClearSeeds}>clear</button>}
        </div>
        {p.seeds.length === 0 && (
          <div className="muted">Pick seeds with ◎ in the collection table, or lasso points and press “Use as seeds”.</div>
        )}
        <div className="seed-list">
        {p.seeds.map((id) => (
          <div key={id} className="seed-item">
            <span>◎ {p.papers[id].title}</span>
            <button className="link" onClick={() => p.onRemoveSeed(id)}>×</button>
          </div>
        ))}
        </div>
        {p.seeds.length > 1 && <div className="muted small">Several seeds: search from the average of their embeddings.</div>}
      </div>

      <fieldset className="settings">
        <legend>Settings</legend>
        <label>Embedding
          <select value={s.method} onChange={(e) => p.onSettings({ ...s, method: e.target.value as SimilaritySettings['method'] })}>
            <option value="specter">Document (transformer-style)</option>
            <option value="glove">Word vectors (averaged)</option>
          </select>
        </label>
        <label>Search space
          <span className="seg">
            {(['nD', '2D'] as const).map((d) => (
              <button key={d} className={s.dims === d ? 'on' : ''} onClick={() => p.onSettings({ ...s, dims: d })}>
                {d === 'nD' ? 'Full embedding' : '2-D projection'}
              </button>
            ))}
          </span>
        </label>
        <label>Results
          <input type="number" min={1} max={200} value={s.k} onChange={(e) => p.onSettings({ ...s, k: Math.max(1, Math.min(200, +e.target.value || 1)) })} />
        </label>
        <button className="primary" disabled={!p.seeds.length || p.loading} onClick={p.onSearch}>
          {p.loading ? 'Searching…' : 'Find similar papers'}
        </button>
      </fieldset>

      {p.error && <div className="error">{p.error}</div>}

      {round && (
        <>
          <div className="row-between">
            <span className="small">
              {p.history.length > 1 && (
                <select value={p.current} onChange={(e) => p.onPickRound(+e.target.value)}>
                  {p.history.map((h, i) => (
                    <option key={i} value={i}>
                      Search {i + 1}: {h.seeds.length} seed{h.seeds.length > 1 ? 's' : ''}, {h.settings.method}, {h.settings.dims}, k={h.settings.k}
                    </option>
                  ))}
                </select>
              )}
              {p.history.length <= 1 && <>{round.results.length} results · {round.settings.method} · {round.settings.dims}</>}
            </span>
            <button className="link" onClick={() => p.onSaveAll(round.results.map((r) => r.id))}>save all</button>
          </div>
          <PaperTable
            rows={round.results.map((r) => ({ paper: p.papers[r.id], score: r.score }))}
            saved={p.saved}
            onToggleSave={p.onToggleSave}
            showScore
            compact
          />
        </>
      )}
    </div>
  )
}
