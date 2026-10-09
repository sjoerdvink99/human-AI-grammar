import { useState } from "react";
import type { Dataset, Doc, EmbedConfig, ScoredDoc, ThemeConfig, Themes } from "../lib/types";
import { buildThemes, DEFAULT_EXTRACT_INSTRUCTION } from "../lib/themes";
import { embed } from "../lib/api";
import { matchByCosine } from "../lib/vector";
import { autoK } from "../lib/kmeans";
import { DEFAULT_THEME_CONFIG } from "../lib/defaults";
import { ResultsTable } from "./ResultsTable";
import { ThemeGraphPanel } from "./ThemeGraphPanel";

export const PALETTE = ["#3b6fd8", "#d8703b", "#3ba86b", "#a33bd8", "#d83b6f", "#8a7a2a", "#2a8a8a", "#666"];

export interface DrillState {
  selected: number[]; // r23
  query: string; // r25
  results: ScoredDoc[]; // r28
  themes: Themes; // r29..r32
}

/** Process 5 (themes), process 6 (drill-down) and process 8 (theme graph). */
export function ThemesTab({
  dataset,
  results,
  embedConfig,
  metaColumns,
  themes,
  onThemes,
  drill,
  onDrill,
}: {
  dataset: Dataset;
  results: ScoredDoc[] | null; // r9
  embedConfig: EmbedConfig;
  metaColumns: string[];
  themes: Themes | null;
  onThemes: (t: Themes | null) => void;
  drill: DrillState | null;
  onDrill: (d: DrillState | null) => void;
}) {
  const [instruction, setInstruction] = useState(DEFAULT_EXTRACT_INSTRUCTION); // r17
  const [cfg, setCfg] = useState<ThemeConfig>(DEFAULT_THEME_CONFIG); // r18
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number[]>([]); // r23
  const [drillQuery, setDrillQuery] = useState(""); // r25

  if (!results) return <section className="card"><p className="warn">Run a semantic search first; themes are found among its results (r9).</p></section>;

  const runThemes = async () => {
    setError(null);
    try {
      const t = await buildThemes(results, { instruction, maxWords: cfg.maxWords, k: cfg.k, model: cfg.model, embedConfig: { ...embedConfig, model: "haiku" } }, setBusy);
      onThemes(t);
      onDrill(null);
      setSelected([]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const inSelected: Doc[] = themes ? themes.docs.filter((_, i) => selected.includes(themes.assignments[i])) : []; // r24

  const runDrill = async () => {
    setError(null);
    try {
      setBusy("model_1 translate: embedding the drill-down query…");
      const [q] = await embed("model_1", [drillQuery], embedConfig); // r26
      setBusy("model_1 translate: embedding the selected documents…");
      const vs = await embed("model_1", inSelected.map((d) => d.text), embedConfig); // r27
      const matched = matchByCosine(q, inSelected, vs, { topK: inSelected.length, minScore: 0 }); // r28
      if (matched.length < 2) throw new Error("Fewer than two documents match this query within the selected themes.");
      const sub = await buildThemes(
        matched,
        { instruction: DEFAULT_EXTRACT_INSTRUCTION, maxWords: cfg.maxWords, k: autoK(matched.length), model: cfg.model, embedConfig: { ...embedConfig, model: "haiku" } },
        setBusy
      );
      onDrill({ selected, query: drillQuery, results: matched, themes: sub });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="stack">
      <section className="card">
        <h3>Find themes in {results.length} search results</h3>
        <label>
          What should be extracted from each result? (r17)
          <input className="grow" value={instruction} onChange={(e) => setInstruction(e.target.value)} />
        </label>
        <div className="row">
          <label>
            Themes (k){" "}
            <input type="number" min={2} max={12} value={cfg.k} onChange={(e) => setCfg({ ...cfg, k: Number(e.target.value) })} style={{ width: 60 }} />
          </label>
          <label>
            Max words per extraction{" "}
            <input type="number" min={1} max={20} value={cfg.maxWords} onChange={(e) => setCfg({ ...cfg, maxWords: Number(e.target.value) })} style={{ width: 60 }} />
          </label>
          <label>
            Extractor (model_2){" "}
            <select value={cfg.model} onChange={(e) => setCfg({ ...cfg, model: e.target.value })}>
              <option value="haiku">haiku</option>
              <option value="sonnet">sonnet</option>
            </select>
          </label>
          <button onClick={runThemes} disabled={!!busy}>
            {themes ? "Re-run themes" : "Find themes"}
          </button>
        </div>
        {busy && <p className="busy">{busy}</p>}
        {error && <p className="error">{error}</p>}
      </section>

      {themes && (
        <>
          <ThemeList themes={themes} dataset={dataset} metaColumns={metaColumns} title="Themes (r21, r22)" />

          <section className="card">
            <h3>Drill down</h3>
            <p className="hint">Pick themes (r23), then search within their documents. The matches are re-clustered into sub-themes.</p>
            <div className="chips">
              {themes.names.map((n, j) => (
                <button
                  key={j}
                  className={`chip ${selected.includes(j) ? "on" : ""}`}
                  style={{ borderColor: PALETTE[j % PALETTE.length] }}
                  onClick={() => setSelected(selected.includes(j) ? selected.filter((x) => x !== j) : [...selected, j])}
                >
                  {n} <span className="muted">{themes.assignments.filter((a) => a === j).length}</span>
                </button>
              ))}
            </div>
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                if (drillQuery.trim() && inSelected.length) runDrill();
              }}
            >
              <span className="muted">{inSelected.length} documents selected (r24)</span>
              <input className="grow" placeholder="Search within the selected themes (r25)" value={drillQuery} onChange={(e) => setDrillQuery(e.target.value)} />
              <button type="submit" disabled={!!busy || !drillQuery.trim() || !inSelected.length}>
                Search & re-cluster
              </button>
            </form>
          </section>

          {drill && <ThemeList themes={drill.themes} dataset={dataset} metaColumns={metaColumns} title={`Sub-themes for “${drill.query}” (r31, r32)`} scores={drill.results} />}

          <ThemeGraphPanel dataset={dataset} themes={themes} sub={drill?.themes ?? null} metaColumns={metaColumns} />
        </>
      )}
    </div>
  );
}

function ThemeList({ themes, dataset, metaColumns, title, scores }: { themes: Themes; dataset: Dataset; metaColumns: string[]; title: string; scores?: ScoredDoc[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const scoreOf = new Map(scores?.map((s) => [s.rowId, s.score]));
  const counts = themes.names.map((_, j) => themes.assignments.filter((a) => a === j).length);
  const max = Math.max(1, ...counts);
  return (
    <section className="card">
      <h3>{title}</h3>
      <ul className="themes">
        {themes.names.map((n, j) => (
          <li key={j} className={open === j ? "open" : ""} onClick={() => setOpen(open === j ? null : j)}>
            <span className="swatch" style={{ background: PALETTE[j % PALETTE.length] }} />
            <span className="name">{n}</span>
            <span className="bar" style={{ width: (counts[j] / max) * 160 }} />
            <span className="muted">{counts[j]}</span>
          </li>
        ))}
      </ul>
      {open !== null && (
        <ResultsTable
          title={`Documents in “${themes.names[open]}”`}
          dataset={dataset}
          metaColumns={metaColumns}
          items={themes.docs
            .map((d, i) => ({ ...d, score: scoreOf.get(d.rowId), extra: { extraction: themes.extractions[i] }, a: themes.assignments[i] }))
            .filter((d) => d.a === open)}
          csvName="theme.csv"
        />
      )}
    </section>
  );
}
