import { useEffect, useMemo, useState } from 'react'
import { loadCorpus, searchBySeeds, type CorpusResponse } from './api'
import { AbstractPanel } from './components/AbstractPanel'
import { FilterBar } from './components/FilterBar'
import { MetaView } from './components/MetaView'
import { PaperTable } from './components/PaperTable'
import { SavedPanel } from './components/SavedPanel'
import { Scatterplot } from './components/Scatterplot'
import { SimilarityPanel } from './components/SimilarityPanel'
import { isFiltering, selectVisible } from './filter'
import { emptyFilters, type Filters, type SimilaritySearch, type SimilaritySettings } from './types'

const PALETTE = ['#0f766e', '#7c3aed', '#b45309', '#be185d', '#4d7c0f', '#475569']
type Tab = 'seeds' | 'abstract' | 'saved'

function useSaved(): [number[], (ids: number[]) => void] {
  const [saved, setSaved] = useState<number[]>(() => JSON.parse(localStorage.getItem('saved_papers') ?? '[]'))
  useEffect(() => localStorage.setItem('saved_papers', JSON.stringify(saved)), [saved])
  return [saved, setSaved]
}

export default function App() {
  const [corpus, setCorpus] = useState<CorpusResponse | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  // process 2
  const [filters, setFilters] = useState<Filters>(emptyFilters)
  // process 5
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [onlySelected, setOnlySelected] = useState(false)
  // process 3
  const [seeds, setSeeds] = useState<number[]>([])
  const [settings, setSettings] = useState<SimilaritySettings>({ method: 'specter', dims: 'nD', k: 25 })
  const [history, setHistory] = useState<SimilaritySearch[]>([])
  const [current, setCurrent] = useState(0)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [showResultsOnCanvas, setShowResultsOnCanvas] = useState(true)
  // process 6
  const [saved, setSaved] = useSaved()
  const savedSet = useMemo(() => new Set(saved), [saved])
  const [tab, setTab] = useState<Tab>('seeds')

  // process 2, [tool_5 translate]: paper_corpus_1 + projections -> collection_table_1 + canvas_1 + meta_view_1
  useEffect(() => {
    loadCorpus().then(setCorpus).catch((e) => setLoadError(String(e.message ?? e)))
  }, [])

  const papers = corpus?.papers ?? []
  // process 2, [tool_5 select]: filters_1 -> visible_papers_1
  const visible = useMemo(() => (isFiltering(filters) ? selectVisible(papers, filters) : null), [papers, filters])
  const venues = useMemo(() => [...new Set(papers.map((p) => p.venue))].sort(), [papers])
  const venueColor = (v: string) => PALETTE[venues.indexOf(v) % PALETTE.length]
  const years: [number, number] = papers.length
    ? [Math.min(...papers.map((p) => p.year)), Math.max(...papers.map((p) => p.year))]
    : [2020, 2020]

  const round = history[current]
  const scores = useMemo(
    () => (tab === 'seeds' && showResultsOnCanvas && round ? new Map(round.results.map((r) => [r.id, r.score])) : null),
    [tab, showResultsOnCanvas, round],
  )

  if (loadError) return <div className="fatal">Could not load the corpus: {loadError}</div>
  if (!corpus) return <div className="fatal">Loading papers…</div>

  const toggle = (list: number[], id: number) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  const toggleFilter = (field: 'keywords' | 'authors' | 'venues', v: string) =>
    setFilters((f) => ({ ...f, [field]: f[field].includes(v) ? f[field].filter((x) => x !== v) : [...f[field], v] }))

  // process 3, [tool_6 match] then [tool_5 translate]
  const runSearch = async () => {
    setSearching(true)
    setSearchError(null)
    try {
      const { results } = await searchBySeeds(seeds, settings)
      setHistory((h) => {
        setCurrent(h.length)
        return [...h, { seeds: [...seeds], settings: { ...settings }, results, at: new Date() }]
      })
      setShowResultsOnCanvas(true)
    } catch (e) {
      setSearchError((e as Error).message)
    } finally {
      setSearching(false)
    }
  }

  // process 5, [tool_5 match] happens in Scatterplot; here the selection is stored
  const onCanvasSelect = (ids: number[], additive: boolean) => {
    setSelected((prev) => {
      if (!additive) return new Set(ids)
      const next = new Set(prev)
      ids.forEach((i) => (next.has(i) && ids.length === 1 ? next.delete(i) : next.add(i)))
      return next
    })
  }

  // collection table rows: visible papers (process 2), selected ones first (process 5)
  let tableIds = papers.map((p) => p.id).filter((id) => !visible || visible.has(id))
  if (selected.size) {
    tableIds = onlySelected
      ? papers.map((p) => p.id).filter((id) => selected.has(id))
      : [...tableIds.filter((id) => selected.has(id)), ...tableIds.filter((id) => !selected.has(id))]
  }
  const canvasMethod = settings.method

  return (
    <div className="app">
      <header>
        <h1>Literature Explorer</h1>
        <span className="muted">
          {papers.length} papers · {visible ? `${visible.size} match filters` : 'no filters'}
          {selected.size > 0 && ` · ${selected.size} selected`}
        </span>
        {isFiltering(filters) && <button className="link" onClick={() => setFilters(emptyFilters)}>reset filters</button>}
      </header>

      <aside className="left">
        <MetaView papers={papers} visible={visible} filters={filters} onToggle={toggleFilter}
          onYear={(y) => setFilters((f) => (f.yearMin === y && f.yearMax === y ? { ...f, yearMin: null, yearMax: null } : { ...f, yearMin: y, yearMax: y }))} />
      </aside>

      <main className="center">
        <FilterBar filters={filters} years={years} onChange={setFilters} />
        <div className="viz-head">
          <span className="seg">
            {(['specter', 'glove'] as const).map((m) => (
              <button key={m} className={canvasMethod === m ? 'on' : ''} onClick={() => setSettings({ ...settings, method: m })}>
                {m === 'specter' ? 'Document embedding' : 'Word-vector embedding'}
              </button>
            ))}
          </span>
          <span className="legend">
            {venues.map((v) => <span key={v}><i style={{ background: venueColor(v) }} />{v}</span>)}
            {scores && <span><i style={{ background: '#2563eb' }} />search result</span>}
            {seeds.length > 0 && <span><i className="ring" />seed</span>}
            {selected.size > 0 && <span><i className="ring orange" />selected</span>}
          </span>
          {round && tab === 'seeds' && (
            <label className="small"><input type="checkbox" checked={showResultsOnCanvas} onChange={(e) => setShowResultsOnCanvas(e.target.checked)} /> show search results</label>
          )}
        </div>
        <Scatterplot
          papers={papers}
          points={corpus.projections[canvasMethod]}
          visible={visible}
          selected={selected}
          seeds={seeds}
          scores={scores}
          venueColor={venueColor}
          onSelect={onCanvasSelect}
        />
        <div className="selection-bar">
          {selected.size === 0 ? (
            <span className="muted small">Click a point or drag a lasso to select papers; shift adds to the selection.</span>
          ) : (
            <>
              <strong>{selected.size} selected</strong>
              <button onClick={() => { setSeeds([...new Set([...seeds, ...selected])]); setTab('seeds') }}>Use as seeds</button>
              <button onClick={() => setSaved([...new Set([...saved, ...selected])])}>Save</button>
              <label className="small"><input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} /> only selected in table</label>
              <button className="link" onClick={() => setSelected(new Set())}>clear</button>
            </>
          )}
        </div>
        <div className="table-wrap">
          <PaperTable
            rows={tableIds.map((id) => ({ paper: papers[id] }))}
            highlighted={selected}
            seeds={seeds}
            saved={savedSet}
            onToggleSeed={(id) => { setSeeds((s) => toggle(s, id)); setTab('seeds') }}
            onToggleSave={(id) => setSaved(toggle(saved, id))}
            empty="No papers match the filters."
          />
        </div>
      </main>

      <aside className="right">
        <nav className="tabs">
          <button className={tab === 'seeds' ? 'on' : ''} onClick={() => setTab('seeds')}>Similar to seeds</button>
          <button className={tab === 'abstract' ? 'on' : ''} onClick={() => setTab('abstract')}>Similar to my abstract</button>
          <button className={tab === 'saved' ? 'on' : ''} onClick={() => setTab('saved')}>Saved ({saved.length})</button>
        </nav>
        <div style={{ display: tab === 'seeds' ? 'block' : 'none' }}>
          <SimilarityPanel
            papers={papers}
            seeds={seeds}
            settings={settings}
            onSettings={setSettings}
            onRemoveSeed={(id) => setSeeds((s) => s.filter((x) => x !== id))}
            onClearSeeds={() => setSeeds([])}
            onSearch={runSearch}
            loading={searching}
            error={searchError}
            history={history}
            current={current}
            onPickRound={setCurrent}
            saved={savedSet}
            onToggleSave={(id) => setSaved(toggle(saved, id))}
            onSaveAll={(ids) => setSaved([...new Set([...saved, ...ids])])}
          />
        </div>
        <div style={{ display: tab === 'abstract' ? 'block' : 'none' }}>
          <AbstractPanel papers={papers} saved={savedSet} onToggleSave={(id) => setSaved(toggle(saved, id))} />
        </div>
        <div style={{ display: tab === 'saved' ? 'block' : 'none' }}>
          <SavedPanel papers={papers} saved={saved} onRemove={(id) => setSaved(saved.filter((x) => x !== id))} onClear={() => setSaved([])} />
        </div>
      </aside>
    </div>
  )
}
