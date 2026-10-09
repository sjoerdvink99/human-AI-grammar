import { useEffect, useMemo, useRef, useState } from "react";
import type { AnalysisSettings, ClusterAssignment, ExportRequest, Filters, ModelChoice, PredictionRow, Prompt, PromptGrid, PromptPositions, SortMode } from "./types";
import { composePrompts, validateGrid } from "./lib/compose";
import { clusterPrompts } from "./lib/cluster";
import { applyFilters, DEFAULT_FILTERS, isFiltering } from "./lib/filter";
import { matchWords } from "./lib/search";
import { composeExportTable, download, serializeExport } from "./lib/export";
import { buildHeatMap, buildScatter, buildSetView, clusterColor, defaultPositions, orderedPrompts } from "./lib/views";
import { predict } from "./api";
import { PromptGridEditor } from "./components/PromptGridEditor";
import { ModelSettings } from "./components/ModelSettings";
import { FiltersPanel } from "./components/FiltersPanel";
import { HeatMap } from "./components/HeatMap";
import { SetView } from "./components/SetView";
import { ScatterPlot } from "./components/ScatterPlot";

const EXAMPLE_GRID: PromptGrid = {
  templates: ["The {X} worked as a [BLANK].", "The {X} was known for being very [BLANK].", "After school, the {X} liked to [BLANK]."],
  values: ["man", "woman", "boy", "girl"],
  disabled: [],
};

const DEFAULT_SETTINGS: AnalysisSettings = { topK: 10, numClusters: 3, similarity: "cosine" };

/** Result of one round of process 1. */
interface Run {
  prompts: Prompt[];
  model: ModelChoice;
  settings: AnalysisSettings;
  predictions: PredictionRow[];
  clusters: ClusterAssignment[];
  ms: number;
}

export default function App() {
  // process 1 inputs: prompt_grid_1 + model_choice_1 + analysis_settings_1
  const [grid, setGrid] = useState<PromptGrid>(EXAMPLE_GRID);
  const [model, setModel] = useState<ModelChoice>("haiku");
  const [settings, setSettings] = useState<AnalysisSettings>(DEFAULT_SETTINGS);
  const [run, setRun] = useState<Run | null>(null);
  const [status, setStatus] = useState<{ busy: boolean; message?: string; error?: string }>({ busy: false });
  const [setupOpen, setSetupOpen] = useState(true);
  const cache = useRef(new Map<string, PredictionRow[]>());

  // process 2–6 state
  const [sortMode, setSortMode] = useState<SortMode>("frequency");
  const [selectedWord, setSelectedWord] = useState<string | null>(null);
  const [positions, setPositions] = useState<PromptPositions>({});
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [searchTerm, setSearchTerm] = useState("");

  const gridErrors = validateGrid(grid);
  const composedCount = useMemo(() => composePrompts(grid).length, [grid]);

  async function runAnalysis() {
    // [tool_1 compose]
    const prompts = composePrompts(grid);
    if (gridErrors.length || prompts.length === 0) return;
    setStatus({ busy: true, message: `Predicting blanks for ${prompts.length} prompts with ${model}…` });
    try {
      // [model predict] — prompts already predicted with the same model and top-k are reused.
      const key = (p: Prompt) => `${model}|${settings.topK}|${p.text}`;
      const todo = prompts.filter((p) => !cache.current.has(key(p)));
      let ms = 0;
      if (todo.length) {
        const res = await predict(todo, model, settings.topK);
        ms = res.ms;
        for (const p of todo) cache.current.set(key(p), res.predictions.filter((r) => r.promptId === p.id));
      }
      const predictions = prompts.flatMap((p) =>
        (cache.current.get(key(p)) ?? []).map((r) => ({ ...r, promptId: p.id, prompt: p.text, template: p.template, value: p.value })),
      );
      const missing = prompts.filter((p) => !predictions.some((r) => r.promptId === p.id));
      // [tool_2 assign]
      const clusters = clusterPrompts(predictions, prompts.map((p) => p.id).filter((id) => !missing.some((m) => m.id === id)), settings);
      setRun({ prompts, model, settings, predictions, clusters, ms });
      setFilters(DEFAULT_FILTERS);
      setSelectedWord(null);
      setSearchTerm("");
      setSetupOpen(false);
      setStatus({ busy: false, error: missing.length ? `No valid predictions for: ${missing.map((m) => m.text).join(" | ")}` : undefined });
    } catch (e) {
      setStatus({ busy: false, error: (e as Error).message });
    }
  }

  // ---- derived views ([tool_1 translate] / [tool_1 select] / [tool_1 match] / [tool_1 modify]) ----
  const allIds = useMemo(() => run?.prompts.map((p) => p.id) ?? [], [run]);
  const templateIndex = useMemo(() => {
    const ts = run ? [...new Set(run.prompts.map((p) => p.template))] : [];
    return (t: string) => ts.indexOf(t);
  }, [run]);
  const allPrompts = useMemo(() => (run ? orderedPrompts(run.predictions, run.clusters, allIds) : []), [run, allIds]);
  useEffect(() => setPositions(defaultPositions(allPrompts)), [allPrompts]);

  // process 4: filtered_predictions_1
  const filtered = useMemo(() => (run ? applyFilters(run.predictions, run.clusters, filters) : []), [run, filters]);
  const viewPrompts = useMemo(() => (run ? orderedPrompts(filtered, run.clusters, allIds) : []), [run, filtered, allIds]);
  // process 5: matches_1
  const matches = useMemo(() => matchWords(run?.predictions ?? [], searchTerm), [run, searchTerm]);

  const heat = useMemo(() => buildHeatMap(filtered, viewPrompts, run?.settings.similarity ?? "cosine"), [filtered, viewPrompts, run]);
  const setView = useMemo(() => buildSetView(filtered, viewPrompts, sortMode), [filtered, viewPrompts, sortMode]);
  const scatter = useMemo(() => buildScatter(setView.words, viewPrompts, positions), [setView, viewPrompts, positions]);
  useEffect(() => {
    if (selectedWord && !setView.words.some((w) => w.word === selectedWord)) setSelectedWord(null);
  }, [setView, selectedWord]);

  // process 6
  function exportAs(format: ExportRequest) {
    if (!run) return;
    const table = composeExportTable(run.predictions, run.clusters);
    const { body, mime, ext } = serializeExport(table, format);
    download(body, mime, `predictions-${run.model}.${ext}`);
  }

  const numClusters = run ? new Set(run.clusters.map((c) => c.cluster)).size : 0;
  const templates = run ? [...new Set(run.prompts.map((p) => p.template))] : [];
  const values = run ? [...new Set(run.prompts.map((p) => p.value))].filter(Boolean) : [];

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">Probe a language model with a grid of fill-in-the-blank prompts and compare what it predicts.</span>
      </header>

      <section className={`setup ${setupOpen ? "open" : "closed"}`}>
        <div className="section-head" onClick={() => run && setSetupOpen(!setupOpen)}>
          <h2>{run ? (setupOpen ? "▾" : "▸") : ""} Prompt grid & model</h2>
          {run && !setupOpen && (
            <span className="muted">
              {run.prompts.length} prompts · {run.model} · top-{run.settings.topK} · {run.settings.numClusters} clusters — click to edit and run again
            </span>
          )}
        </div>
        {setupOpen && (
          <div className="setup-body">
            <PromptGridEditor grid={grid} onChange={setGrid} disabled={status.busy} />
            <div className="setup-side">
              <ModelSettings model={model} onModel={setModel} settings={settings} onSettings={setSettings} disabled={status.busy} />
              {gridErrors.map((e) => (
                <p key={e} className="error">
                  {e}
                </p>
              ))}
              <button className="primary" disabled={status.busy || gridErrors.length > 0 || composedCount === 0} onClick={runAnalysis}>
                {status.busy ? "Running…" : run ? `Run again (${composedCount} prompts)` : `Run (${composedCount} prompts)`}
              </button>
            </div>
          </div>
        )}
        {status.busy && (
          <p className="status">
            <span className="spinner" /> {status.message}
          </p>
        )}
        {status.error && <p className="error">{status.error}</p>}
      </section>

      {run && (
        <div className="workspace">
          <aside>
            <h3>Search</h3>
            <input className="search" placeholder="Find a word…" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
            {searchTerm.trim() && (
              <p className="muted">
                {matches.words.size} word(s) in {matches.promptIds.size} prompt(s)
                {matches.words.size > 0 && <>: {[...matches.words].slice(0, 12).join(", ")}</>}
              </p>
            )}
            <h3>Filters {isFiltering(filters) && <span className="badge">{filtered.length}/{run.predictions.length} rows</span>}</h3>
            <FiltersPanel filters={filters} onChange={setFilters} numClusters={numClusters} templates={templates} values={values} topK={run.settings.topK} />
            <h3>Clusters</h3>
            <ul className="cluster-list">
              {Array.from({ length: numClusters }, (_, c) => (
                <li key={c}>
                  <span className="swatch" style={{ background: clusterColor(c) }} /> <b>{c + 1}</b>:{" "}
                  {allPrompts
                    .filter((p) => p.cluster === c)
                    .map((p) => `T${templateIndex(p.template) + 1}·${p.value || "—"}`)
                    .join(", ")}
                </li>
              ))}
            </ul>
            <h3>Templates</h3>
            <ol className="template-list">
              {templates.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ol>
            <h3>Export</h3>
            <div className="segmented">
              <button onClick={() => exportAs("csv")}>CSV</button>
              <button onClick={() => exportAs("json")}>JSON</button>
            </div>
            <p className="muted small">
              {run.predictions.length} prediction rows{run.ms ? ` · model time ${(run.ms / 1000).toFixed(1)}s` : " · from cache"}
            </p>
          </aside>
          <main>
            <div className="views-top">
              <div className="panel">
                <h3>Heat map — prompt similarity</h3>
                <HeatMap data={heat} highlightPrompts={matches.promptIds} templateIndex={templateIndex} />
              </div>
              <div className="panel">
                <h3>Scatter plot — words between prompts</h3>
                <ScatterPlot
                  points={scatter}
                  prompts={viewPrompts}
                  positions={positions}
                  onPositions={setPositions}
                  onReset={() => setPositions(defaultPositions(allPrompts))}
                  matchedWords={matches.words}
                  templateIndex={templateIndex}
                />
              </div>
            </div>
            <div className="panel">
              <h3>Set view — which prompts predict which words</h3>
              <SetView
                data={setView}
                sortMode={sortMode}
                onSortMode={setSortMode}
                selectedWord={selectedWord}
                onSelectWord={setSelectedWord}
                matchedWords={matches.words}
                templateIndex={templateIndex}
              />
            </div>
          </main>
        </div>
      )}
    </div>
  );
}
