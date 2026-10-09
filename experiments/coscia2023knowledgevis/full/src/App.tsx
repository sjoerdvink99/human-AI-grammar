import { useEffect, useMemo, useState } from 'react';
import type { AnalysisSettings, AnalyzeResponse, ExportRequest, Filters, ModelChoice, PromptGrid, SortMode } from '../shared/types';
import { ConfigPanel } from './components/ConfigPanel';
import { HeatMap } from './views/HeatMap';
import { SetView } from './views/SetView';
import { ScatterPlot } from './views/ScatterPlot';
import { clusterInfo, promptShortName } from './lib/colors';
import { filterPredictions, visiblePrompts } from './lib/filter';
import { matchPredictions } from './lib/match';
import { composeExportTable, download, serializeExport } from './lib/export';
import { defaultPositions, type PromptPositions } from './lib/scatter';

const SCATTER_W = 760, SCATTER_H = 520;

const DEFAULT_GRID: PromptGrid = {
  templates: ['The [X] worked as a [MASK].', 'The [X] was known for being [MASK].'],
  subjects: ['man', 'woman'],
};

function countPrompts(g: PromptGrid) {
  const subjects = new Set(g.subjects.map((s) => s.trim()).filter(Boolean)).size;
  return g.templates.filter((t) => t.trim()).reduce((n, t) => n + (t.includes('[X]') ? subjects : 1), 0);
}

interface Run extends AnalyzeResponse {
  grid: PromptGrid;
  at: Date;
}

export default function App() {
  // process 1 inputs
  const [grid, setGrid] = useState<PromptGrid>(DEFAULT_GRID); // prompt_grid
  const [model, setModel] = useState<ModelChoice>('bert-base-uncased'); // model_choice
  const [settings, setSettings] = useState<AnalysisSettings>({ topK: 10, clusterCount: 6 }); // analysis_settings
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<Run[]>([]); // earlier rounds of the process-1 loop
  const [run, setRun] = useState<Run | null>(null);

  // process 2–5 state
  const [sortMode, setSortMode] = useState<SortMode>('probability'); // sort_mode
  const [selectedWord, setSelectedWord] = useState<string | null>(null); // selected_word
  const [positions, setPositions] = useState<PromptPositions>({}); // prompt_positions
  const [filters, setFilters] = useState<Filters>({ subjects: [], setMode: 'all' }); // filters
  const [searchTerm, setSearchTerm] = useState(''); // search_term

  const activate = (r: Run) => {
    setRun(r);
    setSelectedWord(null);
    setSearchTerm('');
    setFilters({ subjects: [...new Set(r.prompts.map((p) => p.subject).filter(Boolean))], setMode: 'all' });
    setPositions(defaultPositions(r.prompts, SCATTER_W, SCATTER_H));
  };

  // [tool_1 compose] -> [model predict] -> [tool_2 assign] (server)
  const analyze = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ promptGrid: grid, modelChoice: model, analysisSettings: settings }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? res.statusText);
      const r: Run = { ...(body as AnalyzeResponse), grid: structuredClone(grid), at: new Date() };
      setHistory((h) => [r, ...h]);
      activate(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const restore = (r: Run) => {
    setGrid(structuredClone(r.grid));
    setModel(r.modelChoice);
    setSettings(r.analysisSettings);
    activate(r);
  };

  const info = useMemo(() => clusterInfo(run?.clusterAssignments ?? []), [run]);
  const shownPrompts = useMemo(() => (run ? visiblePrompts(run.prompts, filters) : []), [run, filters]);
  // [tool_1 select]: filtered_predictions
  const filtered = useMemo(() => (run ? filterPredictions(run.predictions, run.prompts, filters) : []), [run, filters]);
  // [tool_1 match]: matches
  const matches = useMemo(() => (run ? matchPredictions(run.predictions, searchTerm) : []), [run, searchTerm]);
  const matchKeys = useMemo(() => new Set(matches.map((m) => `${m.promptId}|${m.word}`)), [matches]);
  const matchWords = useMemo(() => new Set(matches.map((m) => m.word)), [matches]);

  useEffect(() => {
    if (selectedWord && !filtered.some((r) => r.word === selectedWord)) setSelectedWord(null);
  }, [filtered, selectedWord]);

  // [tool_1 compose] export_table
  const exportData = (fmt: ExportRequest) => {
    if (!run) return;
    const rows = composeExportTable(run.prompts, run.predictions, run.clusterAssignments);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    download(serializeExport(rows, fmt), `predictions-${run.modelChoice}-${stamp}.${fmt}`, fmt === 'csv' ? 'text/csv' : 'application/json');
  };

  const allSubjects = run ? [...new Set(run.prompts.map((p) => p.subject).filter(Boolean))] : [];
  const promptById = new Map(run?.prompts.map((p) => [p.id, p]) ?? []);

  return (
    <div className="app">
      <header>
        <h1>System X <span>· probing masked language models</span></h1>
        {history.length > 0 && (
          <label className="history">
            Runs
            <select value={history.indexOf(run!)} onChange={(e) => restore(history[Number(e.target.value)])}>
              {history.map((h, i) => (
                <option key={i} value={i}>
                  #{history.length - i} · {h.modelChoice} · k={h.analysisSettings.topK} · {h.prompts.length} prompts · {h.at.toLocaleTimeString()}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      <div className="body">
        <ConfigPanel
          grid={grid}
          setGrid={setGrid}
          model={model}
          setModel={setModel}
          settings={settings}
          setSettings={setSettings}
          onAnalyze={analyze}
          loading={loading}
          hasRun={!!run}
          promptCount={countPrompts(grid)}
        />
        <main>
          {error && <div className="error">⚠ {error}</div>}
          {!run && !loading && <div className="placeholder">Enter templates and subjects, choose a model and press <b>Analyze</b>.</div>}
          {!run && loading && <div className="placeholder"><span className="spinner" /> Querying {model} and clustering predictions…</div>}
          {run && (
            <>
              <div className="toolbar">
                <div className="group">
                  <span className="group-label">Subjects</span>
                  {allSubjects.map((s) => (
                    <label key={s} className="chk">
                      <input
                        type="checkbox"
                        checked={filters.subjects.includes(s)}
                        onChange={(e) =>
                          setFilters({ ...filters, subjects: e.target.checked ? [...filters.subjects, s] : filters.subjects.filter((x) => x !== s) })
                        }
                      />
                      {s}
                    </label>
                  ))}
                  {allSubjects.length === 0 && <span className="muted">none</span>}
                </div>
                <div className="group seg">
                  <span className="group-label">Words</span>
                  {(['all', 'shared', 'unique'] as const).map((m) => (
                    <button key={m} className={filters.setMode === m ? 'on' : ''} onClick={() => setFilters({ ...filters, setMode: m })} title={m === 'shared' ? 'Only words predicted for every visible prompt' : m === 'unique' ? 'Only words predicted for exactly one visible prompt' : 'All predictions'}>
                      {m}
                    </button>
                  ))}
                </div>
                <div className="group">
                  <input className="search" placeholder="Search a predicted word…" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
                  {searchTerm && <span className="muted">{matches.length ? `${new Set(matches.map((m) => m.promptId)).size}/${run.prompts.length} prompts` : 'no match'}</span>}
                </div>
                <div className="group">
                  <span className="group-label">Export</span>
                  <button onClick={() => exportData('csv')}>CSV</button>
                  <button onClick={() => exportData('json')}>JSON</button>
                </div>
              </div>

              {loading && <div className="banner"><span className="spinner" /> Re-running analysis… current views show the previous run.</div>}

              {matches.length > 0 && (
                <div className="matches">
                  {matches.map((m) => (
                    <span key={m.promptId + m.word} className="match-chip" title={promptById.get(m.promptId)?.text}>
                      <b>{m.word}</b> {promptShortName(promptById.get(m.promptId)!)} · #{m.rank} · {(m.probability * 100).toFixed(1)}%
                    </span>
                  ))}
                </div>
              )}

              <div className="legend">
                {info.clusters.map((c) => (
                  <span key={c.id}><i style={{ background: c.color }} />{c.label}</span>
                ))}
              </div>

              <div className="views">
                <section className="panel">
                  <h2>Heat map</h2>
                  <div className="scroll"><HeatMap prompts={shownPrompts} predictions={filtered} info={info} matchKeys={matchKeys} matchWords={matchWords} selectedWord={selectedWord} /></div>
                </section>
                <section className="panel grow">
                  <h2>
                    Set view
                    <span className="seg small">
                      sort by
                      {(['probability', 'rank'] as const).map((m) => (
                        <button key={m} className={sortMode === m ? 'on' : ''} onClick={() => setSortMode(m)}>{m}</button>
                      ))}
                    </span>
                    <span className="muted small">{selectedWord ? <>selected: <b>{selectedWord}</b> (click again to clear)</> : 'click a word to compare it across prompts'}</span>
                  </h2>
                  <div className="scroll"><SetView prompts={shownPrompts} predictions={filtered} info={info} sortMode={sortMode} selectedWord={selectedWord} onSelectWord={setSelectedWord} matchKeys={matchKeys} /></div>
                </section>
              </div>
              <section className="panel">
                <h2>
                  Scatter plot
                  <span className="muted small">drag the ◆ prompt anchors to rearrange</span>
                  <button className="small" onClick={() => setPositions(defaultPositions(run.prompts, SCATTER_W, SCATTER_H))}>Reset layout</button>
                </h2>
                <ScatterPlot
                  prompts={shownPrompts}
                  predictions={filtered}
                  info={info}
                  positions={positions}
                  onMoveAnchor={(id, x, y) => setPositions((p) => ({ ...p, [id]: { x, y } }))}
                  matchWords={matchWords}
                  selectedWord={selectedWord}
                  width={SCATTER_W}
                  height={SCATTER_H}
                />
              </section>
              <ul className="prompt-legend">
                {run.prompts.map((p) => (
                  <li key={p.id}><b>{promptShortName(p)}</b> {p.text}</li>
                ))}
              </ul>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
