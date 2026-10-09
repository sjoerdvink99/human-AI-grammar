import { useMemo, useState } from "react";
import Papa from "papaparse";
import type { Dataset, EmbedConfig, PipelineGraph, Themes } from "./lib/types";
import { columnsFor, defaultPipeline, documents } from "./lib/pipeline";
import { DEFAULT_EMBED_CONFIG } from "./lib/defaults";
import { embed } from "./lib/api";
import { PipelineEditor } from "./components/PipelineEditor";
import { PipelinePanel } from "./components/PipelinePanel";
import { EmbedConfigForm } from "./components/EmbedConfigForm";
import { SearchTab, type SearchState } from "./components/SearchTab";
import { KeywordTab } from "./components/KeywordTab";
import { ThemesTab, type DrillState } from "./components/ThemesTab";
import { MapTab } from "./components/MapTab";

const MAX_ROWS = 1000;
type Tab = "search" | "keyword" | "themes" | "map";

function toDataset(name: string, rows: Record<string, string>[]): Dataset {
  const columns = Object.keys(rows[0] ?? {}).filter((c) => c.trim() !== "");
  return {
    name,
    columns,
    rows: rows.slice(0, MAX_ROWS).map((r, i) => ({ id: i + 1, values: Object.fromEntries(columns.map((c) => [c, String(r[c] ?? "")])) })),
  };
}

export function App() {
  const [dataset, setDataset] = useState<Dataset | null>(null); // r1
  const [pipeline, setPipeline] = useState<PipelineGraph | null>(null); // r2
  const [embedConfig, setEmbedConfig] = useState<EmbedConfig>(DEFAULT_EMBED_CONFIG); // r3
  const [embedded, setEmbedded] = useState<{ key: string; vectors: number[][] } | null>(null); // r4
  const [search, setSearch] = useState<SearchState | null>(null); // r5..r11
  const [themes, setThemes] = useState<Themes | null>(null); // r19..r22
  const [drill, setDrill] = useState<DrillState | null>(null); // r23..r32
  const [tab, setTab] = useState<Tab>("search");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);

  const docs = useMemo(() => (dataset && pipeline ? documents(dataset, pipeline) : []), [dataset, pipeline]);
  const metaColumns = pipeline ? columnsFor(pipeline, "meta") : [];
  const embedKey = JSON.stringify([embedConfig.model, embedConfig.axes, docs.map((d) => d.text)]);
  const embeddings = embedded && embedded.key === embedKey ? embedded.vectors : null;
  const textEmpty = docs.length > 0 && docs.every((d) => !d.text);

  const load = (name: string, rows: Record<string, string>[]) => {
    const ds = toDataset(name, rows);
    if (!ds.rows.length) return setError("The file has no rows.");
    setTruncated(rows.length > MAX_ROWS);
    setDataset(ds);
    setPipeline(defaultPipeline(ds));
    setEmbedded(null);
    setSearch(null);
    setThemes(null);
    setDrill(null);
    setError(null);
  };
  const parseCsv = (name: string, text: string) => {
    const res = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
    if (res.errors.length && !res.data.length) return setError(res.errors[0].message);
    load(name, res.data);
  };

  // Process 1, [model_1 translate]: r1 + r2 + r3 -> r4
  const runEmbed = async () => {
    setError(null);
    setBusy(`model_1 translate: embedding ${docs.length} documents in batches of ${embedConfig.batchSize}…`);
    try {
      const vectors = await embed("model_1", docs.map((d) => d.text), embedConfig);
      setEmbedded({ key: embedKey, vectors });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const themeColors = themes ? new Map(themes.docs.map((d, i) => [d.rowId, themes.assignments[i]])) : null;

  return (
    <div className="app">
      <aside>
        <h1>System X</h1>
        <p className="muted small">Semantic exploration of a text table</p>

        <section>
          <h2>1 · Data (r1)</h2>
          <div className="row">
            <label className="filebtn">
              Upload CSV…
              <input type="file" accept=".csv,text/csv" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) parseCsv(f.name, await f.text()); }} />
            </label>
            <button className="link" onClick={async () => parseCsv("sample-reviews.csv", await (await fetch("/sample-reviews.csv")).text())}>
              Load sample
            </button>
          </div>
          {dataset && (
            <p className="small">
              <strong>{dataset.name}</strong> — {dataset.rows.length} rows, {dataset.columns.length} columns
              {truncated && <span className="warn"> (first {MAX_ROWS} rows kept)</span>}
            </p>
          )}
        </section>

        {dataset && pipeline && (
          <>
            <section>
              <h2>2 · Pipeline (r2)</h2>
              <PipelineEditor graph={pipeline} onChange={setPipeline} />
              {textEmpty && <p className="error">Link at least one column to “Document text”.</p>}
              {docs[0] && <p className="preview small" title="first document">{docs[0].text || "(empty)"}</p>}
              <details>
                <summary>Export / import pipeline</summary>
                <PipelinePanel graph={pipeline} dataset={dataset} onImport={(g) => setPipeline(g)} />
              </details>
            </section>

            <section>
              <h2>3 · Embedding (r3 → r4)</h2>
              <EmbedConfigForm config={embedConfig} onChange={setEmbedConfig} />
              <button className="primary" onClick={runEmbed} disabled={!!busy || textEmpty || embedConfig.axes.filter((a) => a.trim()).length === 0}>
                {embeddings ? "Re-embed dataset" : "Embed dataset"}
              </button>
              {embeddings && <p className="ok small">✓ {embeddings.length} vectors × {embeddings[0]?.length} dims</p>}
              {!embeddings && embedded && <p className="warn small">Pipeline or config changed — embeddings are out of date.</p>}
              {busy && <p className="busy">{busy}</p>}
              {error && <p className="error">{error}</p>}
            </section>
          </>
        )}
      </aside>

      <main>
        {!dataset || !pipeline ? (
          <div className="empty">
            <h2>Start by loading a CSV</h2>
            <p>Each row is one document. Use the pipeline in the sidebar to choose which columns form the text.</p>
          </div>
        ) : (
          <>
            <nav className="tabs">
              {([
                ["search", "Semantic search"],
                ["keyword", "Keyword search"],
                ["themes", "Themes"],
                ["map", "Map"],
              ] as [Tab, string][]).map(([t, label]) => (
                <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
                  {label}
                </button>
              ))}
            </nav>
            <div hidden={tab !== "search"}>
              <SearchTab
                dataset={dataset}
                docs={docs}
                embedConfig={embedConfig}
                embeddings={embeddings}
                metaColumns={metaColumns}
                search={search}
                onSearch={(s) => {
                  setSearch(s);
                  if (!embeddings) setEmbedded({ key: embedKey, vectors: s.docVectors }); // r8 equals r4 for an unchanged config
                  setThemes(null);
                  setDrill(null);
                }}
              />
            </div>
            {tab === "keyword" && <KeywordTab dataset={dataset} docs={docs} metaColumns={metaColumns} />}
            <div hidden={tab !== "themes"}>
              <ThemesTab
                dataset={dataset}
                results={search?.results ?? null}
                embedConfig={embedConfig}
                metaColumns={metaColumns}
                themes={themes}
                onThemes={setThemes}
                drill={drill}
                onDrill={setDrill}
              />
            </div>
            {tab === "map" && <MapTab dataset={dataset} docs={docs} embeddings={embeddings} metaColumns={metaColumns} colorBy={themeColors} />}
          </>
        )}
      </main>
    </div>
  );
}
