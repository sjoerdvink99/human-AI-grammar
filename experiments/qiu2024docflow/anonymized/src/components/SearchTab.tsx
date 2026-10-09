import { useState } from "react";
import type { Dataset, Doc, EmbedConfig, ScoredDoc, SearchConfig } from "../lib/types";
import { embed } from "../lib/api";
import { matchByCosine } from "../lib/vector";
import { ResultsTable } from "./ResultsTable";
import { ScoreHistogram } from "./ScoreHistogram";
import { DEFAULT_SEARCH_CONFIG } from "../lib/defaults";

export interface SearchState {
  query: string; // r5
  config: SearchConfig; // r6
  queryVector: number[]; // r7
  docVectors: number[][]; // r8
  results: ScoredDoc[]; // r9 + r10
}

/** Process 2 (semantic search) and process 3 (threshold on score histogram). */
export function SearchTab({
  dataset,
  docs,
  embedConfig,
  embeddings,
  metaColumns,
  search,
  onSearch,
}: {
  dataset: Dataset;
  docs: Doc[];
  embedConfig: EmbedConfig;
  embeddings: number[][] | null;
  metaColumns: string[];
  search: SearchState | null;
  onSearch: (s: SearchState) => void;
}) {
  const [query, setQuery] = useState(search?.query ?? "");
  const [config, setConfig] = useState<SearchConfig>(search?.config ?? DEFAULT_SEARCH_CONFIG);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [threshold, setThreshold] = useState<number | null>(null); // r13

  const run = async () => {
    setError(null);
    try {
      setBusy("model_1 translate: embedding the query…");
      const [queryVector] = await embed("model_1", [query], embedConfig); // r5 -> r7
      setBusy("model_1 translate: document vectors for matching…");
      const docVectors = await embed("model_1", docs.map((d) => d.text), embedConfig); // r4 -> r8 (cache hit when unchanged)
      setBusy("tool_2 match…");
      const results = matchByCosine(queryVector, docs, docVectors, config); // -> r9 + r10
      setThreshold(null);
      onSearch({ query, config, queryVector, docVectors, results });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const filtered = search && threshold !== null ? search.results.filter((r) => r.score >= threshold) : null; // r9_2

  return (
    <div className="stack">
      <section className="card">
        <h3>Semantic search</h3>
        {!embeddings && <p className="warn">The dataset has not been embedded yet (process 1). Search will embed all documents first.</p>}
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) run();
          }}
        >
          <input className="grow" placeholder="Describe what you are looking for (r5)" value={query} onChange={(e) => setQuery(e.target.value)} />
          <label>
            top-k <input type="number" min={1} value={config.topK} onChange={(e) => setConfig({ ...config, topK: Number(e.target.value) })} style={{ width: 60 }} />
          </label>
          <label>
            min score{" "}
            <input type="number" step={0.05} min={-1} max={1} value={config.minScore} onChange={(e) => setConfig({ ...config, minScore: Number(e.target.value) })} style={{ width: 70 }} />
          </label>
          <button type="submit" disabled={!!busy || !query.trim()}>
            Search
          </button>
        </form>
        {busy && <p className="busy">{busy}</p>}
        {error && (
          <p className="error">
            {error} <button className="link" onClick={run}>Retry</button>
          </p>
        )}
      </section>

      {search && (
        <>
          <section className="card">
            <h3>Score distribution</h3>
            <ScoreHistogram scores={search.results.map((r) => r.score)} threshold={threshold} onThreshold={setThreshold} />
            {filtered && (
              <ResultsTable
                title={`Above threshold (r9_2) — ${filtered.length} of ${search.results.length}`}
                items={filtered}
                dataset={dataset}
                metaColumns={metaColumns}
                csvName="filtered-results.csv"
              />
            )}
          </section>
          <section className="card">
            <ResultsTable title={`Results for “${search.query}” (r11)`} items={search.results} dataset={dataset} metaColumns={metaColumns} csvName="search-results.csv" />
          </section>
        </>
      )}
    </div>
  );
}
